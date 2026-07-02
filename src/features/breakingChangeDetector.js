// Feature 1 — Proactive Breaking Change Alerts
// Triggered by a merged PR webhook (real GitHub or simulated /test endpoint).
// Detects changed API endpoints, finds callers via the dependency graph, alerts affected teams.
const crypto = require('crypto');
const { getDb } = require('../db/sqlite');
const { orgTopology } = require('../cache/orgTopology');
const { completeJSON, SMART_MODEL } = require('../ai/client');
const { octokit, hasToken } = require('../github/client');
const logger = require('../utils/logger');

const DIFF_ANALYSIS_SYSTEM = `You are analyzing a git diff for a merged pull request.
Identify any HTTP API endpoints that were added, removed, or had their parameters/response schema changed.
Return ONLY valid JSON, no prose:
{"changed": [{"method": "GET|POST|PUT|DELETE|PATCH", "path": "/api/v1/...", "change_type": "added|removed|modified", "breaking": true|false, "summary": "one sentence describing what changed"}]}
If no API endpoints changed, return {"changed": []}`;

// Real GitHub path: fetch the diff and ask Claude to identify changed endpoints
async function detectChangedEndpoints(payload) {
  // Simulated test path — change is provided directly, skip GitHub + Claude
  if (payload.__simulated && payload.__simulatedChange) {
    const c = payload.__simulatedChange;
    return [{ method: c.method, path: c.path, change_type: c.change_type, breaking: c.breaking, summary: c.summary }];
  }

  if (!hasToken) {
    logger.warn('No GitHub token — cannot fetch diff for real webhook event');
    return [];
  }

  const [owner, repo] = payload.repository.full_name.split('/');
  const base = payload.pull_request.base.sha;
  const head = payload.pull_request.merge_commit_sha;

  let diffFiles;
  try {
    const compare = await octokit.repos.compareCommits({ owner, repo, base, head });
    diffFiles = compare.data.files || [];
  } catch (err) {
    logger.warn({ err: err.message }, 'Could not fetch PR diff');
    return [];
  }

  const routePattern = /\/(routes?|controllers?|handlers?|api)\/|\.proto$|openapi\.ya?ml$|swagger\.json$/i;
  const relevantFiles = diffFiles.filter(f => routePattern.test(f.filename));
  if (relevantFiles.length === 0) return [];

  const diffText = relevantFiles.map(f => `File: ${f.filename}\n${f.patch || ''}`).join('\n\n').slice(0, 30000);

  try {
    const analysis = await completeJSON(diffText, { model: SMART_MODEL, system: DIFF_ANALYSIS_SYSTEM });
    return analysis.changed || [];
  } catch (err) {
    logger.warn({ err: err.message }, 'Claude diff analysis failed');
    return [];
  }
}

// Find all repos that call a given (method, path) — via service_dependencies + literal endpoint match
function findCallers(sourceRepoId, method, path) {
  const db = getDb();

  // 1. Structured dependency graph lookup (exact endpoint match)
  const endpointId = `${sourceRepoId}:${method}:${path}`;
  const structuralCallers = db.prepare(`
    SELECT DISTINCT sd.caller_repo_id AS repo_id, r.name, r.team_id, sd.caller_file, sd.caller_line, sd.confidence
    FROM service_dependencies sd
    JOIN repos r ON r.id = sd.caller_repo_id
    WHERE sd.endpoint_id = ?
  `).all(endpointId);

  if (structuralCallers.length > 0) return structuralCallers;

  // 2. Fallback: any caller of this repo at all (path-level match failed, but they do call the service)
  const looseCallers = db.prepare(`
    SELECT DISTINCT sd.caller_repo_id AS repo_id, r.name, r.team_id, sd.caller_file, sd.caller_line, sd.confidence
    FROM service_dependencies sd
    JOIN repos r ON r.id = sd.caller_repo_id
    WHERE sd.callee_repo_id = ? AND sd.dependency_type = 'http_call'
  `).all(sourceRepoId);

  return looseCallers.map(c => ({ ...c, confidence: Math.min(c.confidence, 0.6) })); // lower confidence, path didn't match exactly
}

function buildAlertBlocks({ sourceRepo, endpoint, prUrl, callerRepo, callerFile, callerLine, confidence, alertId }) {
  const severityEmoji = endpoint.breaking ? '🔴' : '🟢';
  const severityLabel = endpoint.breaking ? 'Breaking' : 'Additive (informational)';

  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: `${endpoint.breaking ? '⚠️ API Breaking Change Detected' : 'ℹ️ API Change Notice'}` },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*${sourceRepo.name}* just merged a change to an API endpoint that *${callerRepo.name}* calls.`,
      },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Changed Endpoint:*\n\`${endpoint.method} ${endpoint.path}\`` },
        { type: 'mrkdwn', text: `*Change Type:*\n${severityEmoji} ${severityLabel}` },
        { type: 'mrkdwn', text: `*Source Repo:*\n\`${sourceRepo.full_name}\`` },
        { type: 'mrkdwn', text: `*Your Repo:*\n\`${callerRepo.full_name || callerRepo.name}\`` },
      ],
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*What changed:*\n${endpoint.summary || 'No summary available'}` +
          (callerFile ? `\n\n*Your file:* \`${callerFile}${callerLine ? ':' + callerLine : ''}\`` : '') +
          (confidence < 0.8 ? `\n_⚠️ Possible match — confidence ${Math.round(confidence * 100)}%, please verify manually_` : ''),
      },
    },
    {
      type: 'actions',
      elements: [
        ...(prUrl ? [{ type: 'button', text: { type: 'plain_text', text: 'View PR' }, url: prUrl, action_id: 'view_pr' }] : []),
        { type: 'button', text: { type: 'plain_text', text: 'Snooze 1h' }, action_id: 'snooze_alert', value: alertId },
        { type: 'button', text: { type: 'plain_text', text: 'Acknowledge' }, style: 'primary', action_id: 'ack_alert', value: alertId },
      ],
    },
  ];

  return blocks;
}

async function handleMergedPR(payload, slackClient) {
  const db = getDb();
  const sourceRepoFullName = payload.repository.full_name;
  const sourceRepo = db.prepare('SELECT * FROM repos WHERE full_name = ?').get(sourceRepoFullName);

  if (!sourceRepo) {
    logger.warn({ repo: sourceRepoFullName }, 'Repo not found in knowledge base — skipping breaking change check');
    return;
  }

  logger.info({ repo: sourceRepoFullName }, 'Checking for breaking API changes...');

  // 1. Detect changed endpoints
  const changedEndpoints = await detectChangedEndpoints(payload);
  if (changedEndpoints.length === 0) {
    logger.info({ repo: sourceRepoFullName }, 'No API surface changes detected');
    return;
  }

  const prUrl = payload.pull_request?.html_url;

  for (const endpoint of changedEndpoints) {
    // 2. Find callers
    const callers = findCallers(sourceRepo.id, endpoint.method, endpoint.path);
    if (callers.length === 0) {
      logger.info({ endpoint: `${endpoint.method} ${endpoint.path}` }, 'No callers found for changed endpoint');
      continue;
    }

    // 3. Group callers by team, skip self-team
    const byTeam = new Map();
    for (const caller of callers) {
      if (caller.team_id === sourceRepo.team_id) continue; // same team already knows
      if (!byTeam.has(caller.team_id)) byTeam.set(caller.team_id, []);
      byTeam.get(caller.team_id).push(caller);
    }

    if (byTeam.size === 0) {
      logger.info({ endpoint: `${endpoint.method} ${endpoint.path}` }, 'All callers are on the same team — no alert needed');
      continue;
    }

    // 4. Post alert to each affected team's channel
    for (const [teamId, teamCallers] of byTeam) {
      const team = orgTopology.teams.get(teamId) || db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
      if (!team) continue;

      const channelId = team.slack_channel_id;
      if (!channelId) {
        logger.warn({ teamId }, 'No Slack channel for team — cannot alert');
        continue;
      }

      const primaryCaller = teamCallers[0];
      const alertId = crypto.randomUUID();

      db.prepare(`
        INSERT INTO breaking_change_alerts
          (id, source_repo_id, pr_url, endpoint_method, endpoint_path, change_type, change_summary, affected_teams, status, created_at)
        VALUES (?,?,?,?,?,?,?,?, 'active', ?)
      `).run(alertId, sourceRepo.id, prUrl || null, endpoint.method, endpoint.path,
             endpoint.change_type, endpoint.summary || '', JSON.stringify([...byTeam.keys()]), Date.now());

      const blocks = buildAlertBlocks({
        sourceRepo,
        endpoint,
        prUrl,
        callerRepo: primaryCaller,
        callerFile: primaryCaller.caller_file,
        callerLine: primaryCaller.caller_line,
        confidence: primaryCaller.confidence,
        alertId,
      });

      if (slackClient) {
        try {
          const res = await slackClient.chat.postMessage({
            channel: channelId,
            text: `API change alert: ${sourceRepo.name} changed ${endpoint.method} ${endpoint.path}`,
            blocks,
          });
          db.prepare('UPDATE breaking_change_alerts SET slack_message_ts = ? WHERE id = ?').run(res.ts, alertId);
          logger.info({ team: team.name, channel: channelId, endpoint: `${endpoint.method} ${endpoint.path}` }, 'Breaking change alert posted');
        } catch (err) {
          logger.error({ err: err.message, channel: channelId }, 'Failed to post breaking change alert');
        }
      }

      // Rate limit protection between posts
      await new Promise(r => setTimeout(r, 400));
    }
  }
}

module.exports = { handleMergedPR, detectChangedEndpoints, findCallers };
