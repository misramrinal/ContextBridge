// Feature 2 — Incident Command Mode
// Triggered by @mention matching "incident: <service> <error>"
// Resolves service → team → on-call → downstream impact → deployments → runbook, in one brief.
const crypto = require('crypto');
const { getDb } = require('../db/sqlite');
const { searchRepos } = require('../db/fts');
const { orgTopology } = require('../cache/orgTopology');
const { completeJSON, complete, FAST_MODEL, SMART_MODEL } = require('../ai/client');
const { octokit, hasToken } = require('../github/client');
const { getCurrentOnCall } = require('../integrations/pagerduty');
const logger = require('../utils/logger');

const PARSE_SYSTEM = `Extract the service name and error/symptom from an incident report message.
Strip words like "incident:", "incident", "is down", "is failing".
Return ONLY valid JSON: {"service": "auth service", "error": "503 errors", "confidence": 0.9}`;

async function parseIncidentQuery(text) {
  try {
    return await completeJSON(text, { model: FAST_MODEL, system: PARSE_SYSTEM, maxTokens: 100 });
  } catch {
    // Fallback: strip the "incident:" prefix manually
    const cleaned = text.replace(/^incident[:\s]+/i, '').trim();
    return { service: cleaned, error: '', confidence: 0.5 };
  }
}

function resolveService(serviceName) {
  const db = getDb();

  // 1. Exact-ish match on repo name
  const exact = db.prepare(`
    SELECT * FROM repos WHERE name LIKE ? OR full_name LIKE ? LIMIT 1
  `).get(`%${serviceName.replace(/\s+/g, '-')}%`, `%${serviceName.replace(/\s+/g, '-')}%`);
  if (exact) return { repo: exact, confidence: 1.0 };

  // 2. FTS semantic-ish search
  const matches = searchRepos(serviceName, 3);
  if (matches.length > 0) return { repo: matches[0], confidence: 0.75, alternatives: matches.slice(1) };

  return null;
}

// Recursively find downstream dependents (services that call the failing service), up to N levels
function findDownstreamImpact(repoId, maxDepth = 2) {
  const db = getDb();
  const visited = new Set([repoId]);
  const impact = [];
  let frontier = [repoId];

  for (let depth = 1; depth <= maxDepth; depth++) {
    const nextFrontier = [];
    for (const calleeId of frontier) {
      const callers = db.prepare(`
        SELECT DISTINCT r.id, r.name, r.full_name, r.team_id, sd.dependency_type
        FROM service_dependencies sd
        JOIN repos r ON r.id = sd.caller_repo_id
        WHERE sd.callee_repo_id = ?
      `).all(calleeId);

      for (const caller of callers) {
        if (visited.has(caller.id)) continue;
        visited.add(caller.id);
        impact.push({ ...caller, depth, direct: depth === 1 });
        nextFrontier.push(caller.id);
      }
    }
    frontier = nextFrontier;
    if (frontier.length === 0) break;
  }

  return impact;
}

async function fetchRecentDeployments(repoFullName) {
  if (!hasToken) return [];
  const [owner, repo] = repoFullName.split('/');
  try {
    const releases = await octokit.repos.listReleases({ owner, repo, per_page: 3 });
    return releases.data.map(r => ({
      tag: r.tag_name, author: r.author?.login, publishedAt: r.published_at, name: r.name,
    }));
  } catch {
    return [];
  }
}

function severityIcon(depth, dependencyType) {
  if (depth === 1 && dependencyType === 'http_call') return '🔴';
  if (depth === 1) return '🟡';
  return '🟢';
}

function buildIncidentBlocks({ repo, team, lead, onCall, impact, deployments, incidentId }) {
  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: `🚨 Incident Brief: ${repo.name}` },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Owning Team:*\n${team?.slack_channel_id ? `<#${team.slack_channel_id}>` : team?.name || '_Unknown_'}` },
        { type: 'mrkdwn', text: `*On-Call:*\n${onCall ? (onCall.slackUserId ? `<@${onCall.slackUserId}>` : onCall.name) + (onCall.viaPagerDuty ? ' _(PagerDuty)_' : ' _(team lead)_') : '_Unknown_'}` },
        { type: 'mrkdwn', text: `*Repo:*\n<${repo.github_url}|${repo.full_name}>` },
        { type: 'mrkdwn', text: `*Branch:*\n${repo.default_branch || 'main'}` },
      ],
    },
  ];

  if (impact.length > 0) {
    const impactLines = impact
      .sort((a, b) => a.depth - b.depth)
      .slice(0, 8)
      .map(i => `${severityIcon(i.depth, i.dependency_type)} \`${i.name}\` ${i.depth > 1 ? '_(transitive)_' : ''}`)
      .join('\n');
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Downstream Impact (${impact.length} services):*\n${impactLines}` },
    });
  } else {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: '*Downstream Impact:*\nNo known dependents found in the knowledge base.' },
    });
  }

  if (deployments.length > 0) {
    const deployLines = deployments.map(d => `• \`${d.tag}\` — ${d.author ? `@${d.author}` : 'unknown'} — ${d.name || ''}`).join('\n');
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Recent Deployments:*\n${deployLines}` },
    });
  }

  blocks.push({
    type: 'actions',
    elements: [
      { type: 'button', text: { type: 'plain_text', text: 'Send Broadcast' }, style: 'danger', action_id: 'send_incident_broadcast', value: incidentId },
      { type: 'button', text: { type: 'plain_text', text: 'Mark Resolved' }, style: 'primary', action_id: 'resolve_incident', value: incidentId },
    ],
  });

  blocks.push({ type: 'divider' });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · Incident Command_' }] });

  return blocks;
}

async function handleIncidentCommand(text, event) {
  // 1. Parse service + error
  const parsed = await parseIncidentQuery(text);
  logger.debug({ parsed }, 'Incident query parsed');

  // 2. Resolve to a repo
  const resolved = resolveService(parsed.service || text);
  if (!resolved) {
    return {
      text: `I couldn't identify which service you mean by *${parsed.service || text}*.\n` +
        `_Try: \`@contextbridge incident: auth-service 503\`_`,
    };
  }

  const { repo, alternatives } = resolved;
  const db = getDb();

  // 3. Resolve team
  const team = orgTopology.teams.get(repo.team_id) || db.prepare('SELECT * FROM teams WHERE id = ?').get(repo.team_id);

  // 4. Resolve on-call
  let onCall = null;
  if (team?.pagerduty_service_id) {
    onCall = await getCurrentOnCall(team.pagerduty_service_id);
  }
  if (!onCall && team?.lead_user_id) {
    const lead = db.prepare('SELECT * FROM members WHERE id = ?').get(team.lead_user_id);
    if (lead) onCall = { name: lead.display_name, slackUserId: lead.slack_user_id, viaPagerDuty: false };
  }

  // 5. Downstream impact
  const impact = findDownstreamImpact(repo.id, 2);

  // 6. Recent deployments
  const deployments = await fetchRecentDeployments(repo.full_name);

  // 7. Log incident
  const incidentId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO incidents (id, triggered_by, service_name, channel_id, status, notified_teams, created_at)
    VALUES (?,?,?,?,'open',?,?)
  `).run(incidentId, event.user, repo.name, event.channel, JSON.stringify([team?.id].filter(Boolean)), Date.now());

  // 8. Build response
  const blocks = buildIncidentBlocks({ repo, team, onCall, impact, deployments, incidentId });

  if (alternatives?.length > 0) {
    blocks.unshift({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `_Best match shown. Other possible matches: ${alternatives.map(a => `\`${a.name}\``).join(', ')}_` }],
    });
  }

  return { text: `Incident brief for ${repo.name}`, blocks, incidentId };
}

module.exports = { handleIncidentCommand, findDownstreamImpact, resolveService };
