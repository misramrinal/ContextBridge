// Feature 5 — RFC & Design Doc Routing
// Triggered by @mention containing a doc URL + "review this RFC" / "who should review" / "stakeholders for"
// Reads doc content (Google Docs/Notion/Confluence if configured, or raw pasted text), extracts entities,
// maps to owning teams, flags missing stakeholders, generates review request messages.
const { getDb } = require('../db/sqlite');
const { searchRepos } = require('../db/fts');
const { orgTopology } = require('../cache/orgTopology');
const { completeJSON, complete, FAST_MODEL, SMART_MODEL } = require('../ai/client');
const { fetchDocContent, extractUrl } = require('../integrations/docFetcher');
const logger = require('../utils/logger');

const ENTITY_EXTRACT_SYSTEM = `You are extracting technical entities from an engineering RFC/design document.
Return ONLY valid JSON, no prose:
{
  "title": "short title of the RFC",
  "services_mentioned": ["auth-service", "event-bus"],
  "technical_topics": ["real-time", "notifications", "user data", "privacy", "kafka"],
  "missing_stakeholder_hints": ["involves user PII", "uses shared event bus", "public API change"]
}`;

// Rule-based missing-stakeholder detection, supplementing the AI extraction
const STAKEHOLDER_RULES = [
  { pattern: /\b(pii|personal data|user data|privacy|gdpr)\b/i, teamSlug: 'team-security', reason: 'RFC involves user data / PII' },
  { pattern: /\b(database schema|migration|schema change)\b/i, teamSlug: 'team-platform', reason: 'RFC involves a database schema change' },
  { pattern: /\b(public api|external api|third[- ]party integration)\b/i, teamSlug: 'team-platform', reason: 'RFC involves a public-facing API change' },
  { pattern: /\b(mobile|ios|android)\b/i, teamSlug: 'team-mobile', reason: 'RFC involves mobile clients' },
  { pattern: /\b(payment|billing|stripe|refund)\b/i, teamSlug: 'team-payments', reason: 'RFC involves payment processing' },
  { pattern: /\b(auth|login|oauth|jwt|session)\b/i, teamSlug: 'team-identity', reason: 'RFC involves authentication' },
  { pattern: /\b(kafka|event bus|async|consumer|producer)\b/i, teamSlug: 'team-platform', reason: 'RFC depends on the event bus / async infrastructure' },
];

async function extractEntities(docText) {
  try {
    return await completeJSON(docText.slice(0, 20000), { model: SMART_MODEL, system: ENTITY_EXTRACT_SYSTEM, maxTokens: 800 });
  } catch (err) {
    logger.warn({ err: err.message }, 'RFC entity extraction failed');
    return { title: 'Untitled RFC', services_mentioned: [], technical_topics: [], missing_stakeholder_hints: [] };
  }
}

// Map extracted service names to owning teams via repo search
function mapServicesToTeams(serviceNames) {
  const db = getDb();
  const teamMatches = new Map(); // teamId -> {team, reasons: Set, repos: Set}

  for (const service of serviceNames) {
    const matches = searchRepos(service, 1);
    if (matches.length === 0) continue;
    const repo = matches[0];
    if (!repo.team_id) continue;

    if (!teamMatches.has(repo.team_id)) {
      teamMatches.set(repo.team_id, { teamId: repo.team_id, reasons: new Set(), repos: new Set() });
    }
    teamMatches.get(repo.team_id).reasons.add(`owns ${repo.name}, mentioned as "${service}"`);
    teamMatches.get(repo.team_id).repos.add(repo.name);
  }

  return teamMatches;
}

// Apply rule-based stakeholder detection against the full doc text
function detectMissingStakeholders(docText, alreadyIncludedTeamIds) {
  const db = getDb();
  const flagged = [];

  for (const rule of STAKEHOLDER_RULES) {
    if (!rule.pattern.test(docText)) continue;
    const team = db.prepare('SELECT * FROM teams WHERE slug = ?').get(rule.teamSlug);
    if (!team) continue;
    if (alreadyIncludedTeamIds.has(team.id)) continue; // already a reviewer
    flagged.push({ team, reason: rule.reason });
  }

  // Dedup by team id
  const seen = new Set();
  return flagged.filter(f => {
    if (seen.has(f.team.id)) return false;
    seen.add(f.team.id);
    return true;
  });
}

function getTeamContact(teamId) {
  const db = getDb();
  const team = orgTopology.teams.get(teamId) || db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
  if (!team) return null;
  const lead = team.lead_user_id ? db.prepare('SELECT * FROM members WHERE id = ?').get(team.lead_user_id) : null;
  return { team, lead };
}

function buildRfcBlocks({ title, docUrl, reviewers, missing, rfcId }) {
  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: `📄 RFC Stakeholder Analysis` } },
    {
      type: 'section',
      text: { type: 'mrkdwn', text: `*${title}*` + (docUrl ? `\n<${docUrl}|View Document →>` : '') },
    },
  ];

  if (reviewers.length > 0) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Required Reviewers (${reviewers.length} team${reviewers.length > 1 ? 's' : ''}):*` } });
    for (const r of reviewers) {
      const contact = getTeamContact(r.teamId);
      if (!contact) continue;
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `✅ *${contact.team.name}* — ${[...r.reasons].join('; ')}\n` +
            `Contact: ${contact.lead?.slack_user_id ? `<@${contact.lead.slack_user_id}>` : contact.lead?.display_name || '_no lead set_'}` +
            (contact.team.slack_channel_id ? ` | <#${contact.team.slack_channel_id}>` : ''),
        },
      });
    }
  } else {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '_No services matched to specific teams — review may be manual._' } });
  }

  if (missing.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*⚠️ Possibly Missing Stakeholders:*\n` +
          missing.map(m => `🔶 *${m.team.name}* — ${m.reason}${m.team.slack_channel_id ? ` | <#${m.team.slack_channel_id}>` : ''}`).join('\n'),
      },
    });
  }

  blocks.push({
    type: 'actions',
    elements: [
      { type: 'button', text: { type: 'plain_text', text: 'Send Review Requests to All' }, style: 'primary', action_id: 'send_rfc_reviews', value: rfcId },
    ],
  });

  blocks.push({ type: 'divider' });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · RFC Routing_' }] });

  return blocks;
}

// In-memory store for RFC review requests (used by "Send Review Requests" button)
const rfcReports = new Map();

async function handleRfcRouting(text) {
  const url = extractUrl(text);

  let docText;
  let docUrl = url;
  if (url) {
    docText = await fetchDocContent(url);
    if (!docText) {
      return { text: `I found a link (${url}) but couldn't fetch its content. Supported: Google Docs, Notion, Confluence. You can also paste the RFC text directly.` };
    }
  } else {
    // No URL — treat the message itself (minus trigger phrases) as the doc content for testing/demo purposes
    docText = text.replace(/^(review this rfc|rfc review|who should review|stakeholders for)[:\s]*/i, '').trim();
    if (docText.length < 20) {
      return { text: `Please share a document URL (Google Docs / Notion / Confluence) or paste the RFC text directly after your request.` };
    }
  }

  const entities = await extractEntities(docText);
  logger.debug({ entities }, 'RFC entities extracted');

  const teamMatches = mapServicesToTeams(entities.services_mentioned || []);
  const missing = detectMissingStakeholders(docText, new Set(teamMatches.keys()));

  const rfcId = require('crypto').randomUUID();
  rfcReports.set(rfcId, { title: entities.title, teamMatches, missing, docUrl });

  const blocks = buildRfcBlocks({
    title: entities.title || 'Untitled RFC',
    docUrl,
    reviewers: [...teamMatches.values()],
    missing,
    rfcId,
  });

  return { text: `RFC stakeholder analysis: ${entities.title}`, blocks };
}

module.exports = { handleRfcRouting, rfcReports, extractEntities };
