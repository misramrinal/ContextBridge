// Feature 3 — Change Impact Analyzer
// Triggered by @mention matching "analyze impact", "blast radius", "who uses/calls X"
// Finds every caller of a changed API/endpoint/module, classifies severity, offers heads-up broadcast.
const crypto = require('crypto');
const { getDb } = require('../db/sqlite');
const { searchRepos } = require('../db/fts');
const { orgTopology } = require('../cache/orgTopology');
const { completeJSON, complete, FAST_MODEL, SMART_MODEL } = require('../ai/client');
const { octokit, hasToken } = require('../github/client');
const logger = require('../utils/logger');

const EXTRACT_SYSTEM = `Extract the change target from a message asking about API/service impact analysis.
Strip phrasing like "analyze impact of changing", "blast radius of", "who uses", "who calls", "what happens if I change".
Return ONLY valid JSON: {"target": "UserProfile API" or "auth-service" or "/api/v1/refund", "change_type": "api_change|schema_change|removal|unknown"}`;

async function extractChangeTarget(text) {
  try {
    const parsed = await completeJSON(text, { model: FAST_MODEL, system: EXTRACT_SYSTEM, maxTokens: 100 });
    return parsed;
  } catch {
    return { target: text, change_type: 'unknown' };
  }
}

// Find endpoints matching the change target — tries exact path match, then repo+endpoint fuzzy match
function findMatchingEndpoints(target) {
  const db = getDb();

  // Extract a leading HTTP method + path if present (e.g. "POST /api/v1/refund" → method=POST, path=/api/v1/refund)
  const methodPathMatch = target.match(/^(GET|POST|PUT|PATCH|DELETE)?\s*(\/\S+)/i);
  const method = methodPathMatch?.[1]?.toUpperCase();
  const path = methodPathMatch?.[2];

  if (path) {
    const params = method ? [path, method] : [path];
    const sql = method
      ? `SELECT e.*, r.name AS repo_name, r.full_name, r.team_id FROM repo_api_endpoints e JOIN repos r ON r.id = e.repo_id WHERE e.path = ? AND e.method = ?`
      : `SELECT e.*, r.name AS repo_name, r.full_name, r.team_id FROM repo_api_endpoints e JOIN repos r ON r.id = e.repo_id WHERE e.path = ?`;
    const exact = db.prepare(sql).all(...params);
    if (exact.length > 0) return exact;

    // Method didn't match but path did — retry path-only
    if (method) {
      const pathOnly = db.prepare(
        `SELECT e.*, r.name AS repo_name, r.full_name, r.team_id FROM repo_api_endpoints e JOIN repos r ON r.id = e.repo_id WHERE e.path = ?`
      ).all(path);
      if (pathOnly.length > 0) return pathOnly;
    }
  }

  // Fuzzy match against repo name + endpoint description — strip slashes/method tokens, FTS5 can't parse them
  const safeTarget = target.replace(/^(GET|POST|PUT|PATCH|DELETE)\s+/i, '').replace(/[\/]/g, ' ').trim();
  const repoMatches = searchRepos(safeTarget || target, 3);
  if (repoMatches.length === 0) return [];

  const topRepo = repoMatches[0];
  const endpoints = db.prepare(`
    SELECT e.*, r.name AS repo_name, r.full_name, r.team_id
    FROM repo_api_endpoints e JOIN repos r ON r.id = e.repo_id
    WHERE r.id = ?
  `).all(topRepo.id);

  return endpoints;
}

// Find all callers of a given endpoint, direct + transitive, with severity classification
function findCallersWithSeverity(endpoint, changeType) {
  const db = getDb();

  const direct = db.prepare(`
    SELECT DISTINCT sd.caller_repo_id AS repo_id, r.name, r.full_name, r.team_id, r.default_branch,
           sd.caller_file, sd.caller_line, sd.confidence, sd.dependency_type
    FROM service_dependencies sd
    JOIN repos r ON r.id = sd.caller_repo_id
    WHERE sd.endpoint_id = ?
  `).all(endpoint.id);

  // If no exact endpoint-level matches, fall back to repo-level callers
  let callers = direct;
  if (callers.length === 0) {
    callers = db.prepare(`
      SELECT DISTINCT sd.caller_repo_id AS repo_id, r.name, r.full_name, r.team_id, r.default_branch,
             sd.caller_file, sd.caller_line, sd.confidence, sd.dependency_type
      FROM service_dependencies sd
      JOIN repos r ON r.id = sd.caller_repo_id
      WHERE sd.callee_repo_id = ?
    `).all(endpoint.repo_id);
  }

  const breaking = changeType !== 'unknown' && changeType !== 'addition';

  return callers.map(c => {
    let severity;
    if (c.dependency_type === 'http_call' && breaking) severity = 'CRITICAL';
    else if (c.dependency_type === 'http_call') severity = 'MEDIUM';
    else severity = 'LOW';
    return { ...c, severity };
  });
}

function severityIcon(severity) {
  return { CRITICAL: '🔴', MEDIUM: '🟡', LOW: '🟢' }[severity] || '⚪';
}

function buildFileLink(repo, filePath, line) {
  if (!filePath) return null;
  const branch = repo.default_branch || 'main';
  return `${repo.github_url || `https://github.com/${repo.full_name}`}/blob/${branch}/${filePath}${line ? `#L${line}` : ''}`;
}

function buildImpactBlocks({ endpoint, callers, changeId }) {
  const severityOrder = { CRITICAL: 0, MEDIUM: 1, LOW: 2 };
  const sorted = [...callers].sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: `📍 Change Impact Report` },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Changing:* \`${endpoint.method || ''} ${endpoint.path || ''}\` in \`${endpoint.full_name}\`\n${callers.length} service(s) consume this.`,
      },
    },
  ];

  for (const caller of sorted.slice(0, 8)) {
    const team = orgTopology.teams.get(caller.team_id);
    const fileLink = buildFileLink(caller, caller.caller_file, caller.caller_line);
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `${severityIcon(caller.severity)} *${caller.severity} — ${caller.name}* ${team ? `(${team.name}${team.slack_channel_id ? ` | <#${team.slack_channel_id}>` : ''})` : ''}\n` +
          (caller.caller_file ? `\`${caller.caller_file}${caller.caller_line ? ':' + caller.caller_line : ''}\` — ${caller.dependency_type}` : `_${caller.dependency_type}_`) +
          (fileLink ? ` <${fileLink}|View File →>` : '') +
          (caller.confidence < 0.8 ? `\n_⚠️ confidence ${Math.round(caller.confidence * 100)}%_` : ''),
      },
    });
  }

  if (callers.length > 8) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `_...and ${callers.length - 8} more_` }] });
  }

  blocks.push({
    type: 'actions',
    elements: [
      { type: 'button', text: { type: 'plain_text', text: 'Send Heads-Up to All Teams' }, style: 'primary', action_id: 'send_impact_headsup', value: changeId },
    ],
  });

  blocks.push({ type: 'divider' });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · Change Impact Analyzer_' }] });

  return blocks;
}

// In-memory store for impact reports (used by the "Send Heads-Up" button)
const impactReports = new Map();

async function handleChangeImpact(text) {
  const extracted = await extractChangeTarget(text);
  logger.debug({ extracted }, 'Change impact target extracted');

  const endpoints = findMatchingEndpoints(extracted.target || text);
  if (endpoints.length === 0) {
    return {
      text: `I couldn't find any API endpoints matching *${extracted.target || text}*.\n` +
        `_Try: \`@contextbridge analyze impact of changing POST /api/v1/refund\` or \`@contextbridge blast radius of auth-service\`_`,
    };
  }

  // If change target matched multiple endpoints in a repo, analyze all of them and merge callers
  const allCallers = [];
  const seen = new Set();
  for (const endpoint of endpoints) {
    const callers = findCallersWithSeverity(endpoint, extracted.change_type);
    for (const c of callers) {
      const key = `${c.repo_id}:${c.caller_file || ''}:${c.caller_line || ''}`;
      if (!seen.has(key)) { seen.add(key); allCallers.push(c); }
    }
  }

  if (allCallers.length === 0) {
    return {
      text: `*${endpoints[0].full_name}* — no callers found for this endpoint in the knowledge base.\n` +
        `Either this is unused internally, or callers are outside the indexed org.`,
    };
  }

  const changeId = crypto.randomUUID();
  impactReports.set(changeId, { endpoint: endpoints[0], callers: allCallers });

  const blocks = buildImpactBlocks({ endpoint: endpoints[0], callers: allCallers, changeId });
  return { text: `Change impact report for ${endpoints[0].full_name}`, blocks };
}

module.exports = { handleChangeImpact, impactReports, findMatchingEndpoints, findCallersWithSeverity };
