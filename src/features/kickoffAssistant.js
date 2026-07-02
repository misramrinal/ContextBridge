// Feature 6 — Project Kickoff Assistant
// Triggered by a plain-English description of a new project + "who do I need to coordinate with"
// Maps mentioned systems to teams, surfaces reusable services, drafts kickoff messages + meeting agenda.
const crypto = require('crypto');
const { getDb } = require('../db/sqlite');
const { searchRepos } = require('../db/fts');
const { orgTopology } = require('../cache/orgTopology');
const { completeJSON, complete, FAST_MODEL, SMART_MODEL } = require('../ai/client');
const logger = require('../utils/logger');

const EXTRACT_SYSTEM = `You are analyzing a plain-English description of a new engineering project.
Return ONLY valid JSON, no prose:
{
  "project_name": "short name for the project",
  "systems_mentioned": ["payments", "user profiles", "event bus"],
  "capabilities_needed": ["real-time messaging", "push notifications", "user data enrichment"]
}`;

async function extractProjectInfo(text) {
  try {
    return await completeJSON(text, { model: SMART_MODEL, system: EXTRACT_SYSTEM, maxTokens: 400 });
  } catch (err) {
    logger.warn({ err: err.message }, 'Kickoff extraction failed');
    return { project_name: 'New Project', systems_mentioned: [], capabilities_needed: [] };
  }
}

// Map mentioned systems to their owning teams via repo search
function findCoordinationTeams(systemsMentioned) {
  const db = getDb();
  const teams = new Map(); // teamId -> {team, matchedRepos: Set, mentionedAs: Set}

  for (const system of systemsMentioned) {
    const matches = searchRepos(system, 1);
    if (matches.length === 0 || !matches[0].team_id) continue;
    const repo = matches[0];

    if (!teams.has(repo.team_id)) {
      teams.set(repo.team_id, { teamId: repo.team_id, matchedRepos: new Set(), mentionedAs: new Set() });
    }
    teams.get(repo.team_id).matchedRepos.add(repo.name);
    teams.get(repo.team_id).mentionedAs.add(system);
  }

  return teams;
}

// Find existing repos whose ai_summary/description matches the needed capabilities — reuse candidates
function findReusableServices(capabilitiesNeeded, excludeTeamIds) {
  const db = getDb();
  const candidates = new Map(); // repoId -> repo + matchedCapabilities

  for (const capability of capabilitiesNeeded) {
    const matches = searchRepos(capability, 2);
    for (const repo of matches) {
      if (!candidates.has(repo.id)) candidates.set(repo.id, { ...repo, matchedCapabilities: new Set() });
      candidates.get(repo.id).matchedCapabilities.add(capability);
    }
  }

  return [...candidates.values()].slice(0, 3);
}

function getTeamContact(teamId) {
  const db = getDb();
  const team = orgTopology.teams.get(teamId) || db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
  if (!team) return null;
  const lead = team.lead_user_id ? db.prepare('SELECT * FROM members WHERE id = ?').get(team.lead_user_id) : null;
  return { team, lead };
}

async function generateKickoffMessage(projectName, teamName, matchedRepos) {
  try {
    const msg = await complete(
      `Write a short (2-3 sentence), friendly Slack kickoff message from an engineer to ${teamName} ` +
      `announcing they're starting a new project called "${projectName}" that will interact with ${[...matchedRepos].join(', ')}. ` +
      `Ask them to be available for questions. No greeting like "Hi team" needed — just the message body. No quotes.`,
      { model: FAST_MODEL, maxTokens: 150 }
    );
    return msg.replace(/^["']|["']$/g, '');
  } catch {
    return `Starting a new project "${projectName}" that will interact with ${[...matchedRepos].join(', ')}. Would love to sync when you have a moment!`;
  }
}

function buildKickoffBlocks({ projectName, teams, reusable, kickoffId }) {
  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: `🚀 Project Kickoff: ${projectName}` } },
  ];

  if (teams.length > 0) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Teams to Coordinate With (${teams.length}):*` } });
    for (const t of teams) {
      const contact = getTeamContact(t.teamId);
      if (!contact) continue;
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `👥 *${contact.team.name}* — owns ${[...t.matchedRepos].join(', ')}\n` +
            `Contact: ${contact.lead?.slack_user_id ? `<@${contact.lead.slack_user_id}>` : contact.lead?.display_name || '_no lead set_'}` +
            (contact.team.slack_channel_id ? ` | <#${contact.team.slack_channel_id}>` : ''),
        },
      });
    }
  } else {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '_No matching teams found — this may be a greenfield area of the org._' } });
  }

  if (reusable.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*♻️ Existing Services You Could Reuse:*\n` +
          reusable.map(r => `• \`${r.name}\` (${r.team_name || 'unknown team'}) — matches: ${[...r.matchedCapabilities].join(', ')}\n  _${(r.ai_summary || '').slice(0, 120)}${r.ai_summary?.length > 120 ? '...' : ''}_`).join('\n'),
      },
    });
  }

  blocks.push({
    type: 'actions',
    elements: [
      { type: 'button', text: { type: 'plain_text', text: 'Send Kickoff Messages to All Teams' }, style: 'primary', action_id: 'send_kickoff_messages', value: kickoffId },
    ],
  });

  blocks.push({ type: 'divider' });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · Project Kickoff Assistant_' }] });

  return blocks;
}

// In-memory store for kickoff reports (used by the "Send Kickoff Messages" button)
const kickoffReports = new Map();

async function handleKickoffAssistant(text) {
  const extracted = await extractProjectInfo(text);
  logger.debug({ extracted }, 'Kickoff project info extracted');

  const teamsMap = findCoordinationTeams(extracted.systems_mentioned || []);
  const reusable = findReusableServices(extracted.capabilities_needed || [], new Set(teamsMap.keys()));

  const kickoffId = crypto.randomUUID();
  kickoffReports.set(kickoffId, { projectName: extracted.project_name, teamsMap, reusable });

  const blocks = buildKickoffBlocks({
    projectName: extracted.project_name || 'New Project',
    teams: [...teamsMap.values()],
    reusable,
    kickoffId,
  });

  return { text: `Kickoff assistant: ${extracted.project_name}`, blocks };
}

module.exports = { handleKickoffAssistant, kickoffReports, generateKickoffMessage };
