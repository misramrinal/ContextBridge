// Slack Block Kit button action handlers for Phase 3 features
const app = require('../app');
const { getDb } = require('../../db/sqlite');
const { orgTopology } = require('../../cache/orgTopology');
const { setContext } = require('../../cache/conversationContext');
const logger = require('../../utils/logger');

// ── Breaking Change Alert actions ────────────────────────────────────────────

app.action('ack_alert', async ({ ack, body, client }) => {
  await ack();
  const alertId = body.actions[0].value;
  const db = getDb();
  db.prepare("UPDATE breaking_change_alerts SET status = 'acknowledged' WHERE id = ?").run(alertId);

  try {
    await client.chat.update({
      channel: body.channel.id,
      ts: body.message.ts,
      text: body.message.text,
      blocks: replaceActionsWithStatus(body.message.blocks, `✅ Acknowledged by <@${body.user.id}>`),
    });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to update acknowledged alert');
  }
});

app.action('snooze_alert', async ({ ack, body, client }) => {
  await ack();
  const alertId = body.actions[0].value;
  const db = getDb();
  db.prepare("UPDATE breaking_change_alerts SET status = 'snoozed' WHERE id = ?").run(alertId);

  const snoozeUntil = new Date(Date.now() + 60 * 60 * 1000).toLocaleTimeString();
  try {
    await client.chat.update({
      channel: body.channel.id,
      ts: body.message.ts,
      text: body.message.text,
      blocks: replaceActionsWithStatus(body.message.blocks, `😴 Snoozed by <@${body.user.id}> until ${snoozeUntil}`),
    });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to update snoozed alert');
  }
});

app.action('view_pr', async ({ ack }) => {
  await ack(); // it's a URL button — Slack opens the link automatically
});

// ── Incident Command actions ─────────────────────────────────────────────────

app.action('send_incident_broadcast', async ({ ack, body, client }) => {
  await ack();
  const incidentId = body.actions[0].value;
  const db = getDb();
  const incident = db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId);
  if (!incident) return;

  const notifiedTeams = JSON.parse(incident.notified_teams || '[]');
  const repo = db.prepare('SELECT * FROM repos WHERE name = ?').get(incident.service_name);

  // Broadcast to the owning team's channel + any downstream teams already computed
  const teamsToNotify = new Set(notifiedTeams);
  if (repo) {
    const dependents = db.prepare(`
      SELECT DISTINCT r.team_id FROM service_dependencies sd
      JOIN repos r ON r.id = sd.caller_repo_id
      WHERE sd.callee_repo_id = ?
    `).all(repo.id);
    dependents.forEach(d => d.team_id && teamsToNotify.add(d.team_id));
  }

  let sent = 0;
  const notifiedChannels = [];
  for (const teamId of teamsToNotify) {
    const team = orgTopology.teams.get(teamId) || db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
    if (!team?.slack_channel_id) continue;

    try {
      await client.chat.postMessage({
        channel: team.slack_channel_id,
        text: `🚨 *Incident Broadcast*: \`${incident.service_name}\` is experiencing issues. ` +
              `Triggered by <@${incident.triggered_by}>. Check <#${incident.channel_id}> for the full incident brief.`,
      });
      sent++;
      notifiedChannels.push({ teamName: team.name, channelId: team.slack_channel_id });
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      logger.warn({ err: err.message, team: team.name }, 'Failed to broadcast to team');
    }
  }

  const summaryText = sent > 0
    ? `📢 Broadcast sent to ${sent} channel(s): ` +
      notifiedChannels.map(c => `<#${c.channelId}> (${c.teamName})`).join(', ')
    : '📢 Broadcast sent to 0 channels — no teams had a linked Slack channel.';

  // Store as conversation context so a follow-up like "which channels?" in this
  // channel can be answered without the user having to scroll back up.
  setContext(body.channel.id, {
    question: `[button click] Send Broadcast for incident: ${incident.service_name}`,
    responseText: summaryText,
  });

  try {
    await client.chat.postMessage({
      channel: body.channel.id,
      thread_ts: body.message.ts,
      text: summaryText,
    });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to confirm broadcast');
  }
});

app.action('resolve_incident', async ({ ack, body, client }) => {
  await ack();
  const incidentId = body.actions[0].value;
  const db = getDb();
  db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = ? WHERE id = ?").run(Date.now(), incidentId);

  try {
    await client.chat.update({
      channel: body.channel.id,
      ts: body.message.ts,
      text: body.message.text,
      blocks: replaceActionsWithStatus(body.message.blocks, `✅ Resolved by <@${body.user.id}>`),
    });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to update resolved incident');
  }
});

app.action('page_oncall', async ({ ack }) => {
  await ack();
});

// ── Change Impact Analyzer actions ───────────────────────────────────────────

app.action('send_impact_headsup', async ({ ack, body, client }) => {
  await ack();
  const changeId = body.actions[0].value;
  const { impactReports } = require('../../features/changeImpactAnalyzer');
  const report = impactReports.get(changeId);

  if (!report) {
    try {
      await client.chat.postMessage({ channel: body.channel.id, thread_ts: body.message.ts, text: 'This impact report has expired — please re-run the analysis.' });
    } catch {}
    return;
  }

  // Group callers by team, dedupe
  const teamIds = new Set(report.callers.map(c => c.team_id).filter(Boolean));
  let sent = 0;
  const notifiedChannels = [];

  for (const teamId of teamIds) {
    const team = orgTopology.teams.get(teamId) || getDb().prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
    if (!team?.slack_channel_id) continue;

    const teamCallers = report.callers.filter(c => c.team_id === teamId);
    const repoNames = [...new Set(teamCallers.map(c => c.name))].join(', ');

    try {
      await client.chat.postMessage({
        channel: team.slack_channel_id,
        text: `📍 *Heads-up*: An upcoming change to \`${report.endpoint.method || ''} ${report.endpoint.path || ''}\` in \`${report.endpoint.full_name}\` ` +
              `affects your service(s): \`${repoNames}\`. Triggered by <@${body.user.id}>. Please review before it ships.`,
      });
      sent++;
      notifiedChannels.push({ teamName: team.name, channelId: team.slack_channel_id, repos: repoNames });
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      logger.warn({ err: err.message, team: team.name }, 'Failed to send impact heads-up');
    }
  }

  const summaryText = sent > 0
    ? `📢 Heads-up sent to ${sent} team channel(s): ` +
      notifiedChannels.map(c => `<#${c.channelId}> (${c.teamName}, affects: ${c.repos})`).join('; ')
    : '📢 Heads-up sent to 0 channels — no affected teams had a linked Slack channel.';

  setContext(body.channel.id, {
    question: `[button click] Send Heads-Up for change to ${report.endpoint.method || ''} ${report.endpoint.path || ''}`,
    responseText: summaryText,
  });

  try {
    await client.chat.postMessage({
      channel: body.channel.id,
      thread_ts: body.message.ts,
      text: summaryText,
    });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to confirm heads-up broadcast');
  }
});

// ── Expertise Finder actions ─────────────────────────────────────────────────

app.action('dm_expert', async ({ ack, body, client }) => {
  await ack();
  const expertSlackId = body.actions[0].value;

  try {
    const dm = await client.conversations.open({ users: expertSlackId });
    await client.chat.postMessage({
      channel: dm.channel.id,
      text: `Hi! <@${body.user.id}> was pointed to you by ContextBridge for a question — they may reach out shortly.`,
    });
    await client.chat.postMessage({
      channel: body.channel.id,
      thread_ts: body.message.ts,
      text: `✉️ Opened a DM with <@${expertSlackId}>.`,
    });
  } catch (err) {
    logger.warn({ err: err.message }, 'Failed to open DM with expert');
    try {
      await client.chat.postMessage({ channel: body.channel.id, thread_ts: body.message.ts, text: `Could not open a DM automatically — try messaging <@${expertSlackId}> directly.` });
    } catch {}
  }
});

app.action('noop_ask_channel', async ({ ack, body, client }) => {
  await ack();
  const channelId = body.actions[0].value;
  try {
    await client.chat.postMessage({
      channel: body.channel.id,
      thread_ts: body.message.ts,
      text: `💬 Head over to <#${channelId}> to ask there.`,
    });
  } catch (err) {
    logger.warn({ err: err.message }, 'Failed to post ask-channel confirmation');
  }
});

// ── RFC Routing actions ───────────────────────────────────────────────────────

app.action('send_rfc_reviews', async ({ ack, body, client }) => {
  await ack();
  const rfcId = body.actions[0].value;
  const { rfcReports } = require('../../features/rfcRouter');
  const report = rfcReports.get(rfcId);

  if (!report) {
    try { await client.chat.postMessage({ channel: body.channel.id, thread_ts: body.message.ts, text: 'This RFC report has expired — please re-run the analysis.' }); } catch {}
    return;
  }

  const allTeamIds = [...report.teamMatches.keys(), ...report.missing.map(m => m.team.id)];
  let sent = 0;
  const notifiedChannels = [];

  for (const teamId of allTeamIds) {
    const team = orgTopology.teams.get(teamId) || getDb().prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
    if (!team?.slack_channel_id) continue;

    try {
      await client.chat.postMessage({
        channel: team.slack_channel_id,
        text: `📄 *Review Request*: <@${body.user.id}> is requesting your team's review on RFC "*${report.title}*"` +
              (report.docUrl ? ` — <${report.docUrl}|view document>` : '') +
              `. Please take a look when you have a chance.`,
      });
      sent++;
      notifiedChannels.push({ teamName: team.name, channelId: team.slack_channel_id });
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      logger.warn({ err: err.message, team: team.name }, 'Failed to send RFC review request');
    }
  }

  const summaryText = sent > 0
    ? `📢 Review requests sent to ${sent} team channel(s): ` +
      notifiedChannels.map(c => `<#${c.channelId}> (${c.teamName})`).join(', ')
    : '📢 Review requests sent to 0 channels — no matched teams had a linked Slack channel.';

  setContext(body.channel.id, {
    question: `[button click] Send Review Requests for RFC: ${report.title}`,
    responseText: summaryText,
  });

  try {
    await client.chat.postMessage({ channel: body.channel.id, thread_ts: body.message.ts, text: summaryText });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to confirm RFC review broadcast');
  }
});

// ── Kickoff Assistant actions ─────────────────────────────────────────────────

app.action('send_kickoff_messages', async ({ ack, body, client }) => {
  await ack();
  const kickoffId = body.actions[0].value;
  const { kickoffReports, generateKickoffMessage } = require('../../features/kickoffAssistant');
  const report = kickoffReports.get(kickoffId);

  if (!report) {
    try { await client.chat.postMessage({ channel: body.channel.id, thread_ts: body.message.ts, text: 'This kickoff report has expired — please re-run the assistant.' }); } catch {}
    return;
  }

  let sent = 0;
  const notifiedChannels = [];
  for (const [teamId, teamInfo] of report.teamsMap) {
    const team = orgTopology.teams.get(teamId) || getDb().prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
    if (!team?.slack_channel_id) continue;

    const message = await generateKickoffMessage(report.projectName, team.name, teamInfo.matchedRepos);

    try {
      await client.chat.postMessage({
        channel: team.slack_channel_id,
        text: `🚀 *Kickoff*: <@${body.user.id}> says: ${message}`,
      });
      sent++;
      notifiedChannels.push({ teamName: team.name, channelId: team.slack_channel_id });
      await new Promise(r => setTimeout(r, 400));
    } catch (err) {
      logger.warn({ err: err.message, team: team.name }, 'Failed to send kickoff message');
    }
  }

  const summaryText = sent > 0
    ? `📢 Kickoff messages sent to ${sent} team channel(s): ` +
      notifiedChannels.map(c => `<#${c.channelId}> (${c.teamName})`).join(', ')
    : '📢 Kickoff messages sent to 0 channels — no matched teams had a linked Slack channel.';

  setContext(body.channel.id, {
    question: `[button click] Send Kickoff Messages for project: ${report.projectName}`,
    responseText: summaryText,
  });

  try {
    await client.chat.postMessage({ channel: body.channel.id, thread_ts: body.message.ts, text: summaryText });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to confirm kickoff broadcast');
  }
});

// ── Shared helper ─────────────────────────────────────────────────────────────

// Replaces the "actions" block with a status context line
function replaceActionsWithStatus(blocks, statusText) {
  const filtered = (blocks || []).filter(b => b.type !== 'actions');
  filtered.push({ type: 'context', elements: [{ type: 'mrkdwn', text: statusText }] });
  return filtered;
}

module.exports = {};
