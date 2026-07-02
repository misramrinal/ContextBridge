// ORG_LOOKUP — answers "who owns X", "what does Y do", "find the team for Z"
const { searchRepos, searchMembers } = require('../db/fts');
const { getDb } = require('../db/sqlite');
const { completeJSON, FAST_MODEL } = require('../ai/client');
const logger = require('../utils/logger');

const EXTRACT_SYSTEM = `Extract ONLY the service, repo, team, or person name being asked about.
Strip all question words: "who owns", "what does", "which team", "find", "owner", "ownership", "do", "does", "responsible for", "in charge of".
Return ONLY valid JSON with no explanation:
{"query": "auth-service", "type": "repo|team|member|any"}

Examples:
"who owns the auth service?" → {"query": "auth service", "type": "repo"}
"what does mobile-bff do?" → {"query": "mobile-bff", "type": "repo"}
"who is the lead for team payments?" → {"query": "payments", "type": "team"}
"find ravi kumar" → {"query": "ravi kumar", "type": "member"}
"which team owns order-service?" → {"query": "order service", "type": "repo"}`;

// Strip common question phrases to get a clean entity name for searching
function stripQuestionWords(text) {
  return text
    .toLowerCase()
    .replace(/who owns?|what does|which team (owns?|is responsible for)?|find me|find|tell me about|who is (the )?(lead|owner|expert) (for|of|in|on)|ownership of|responsible for|in charge of/gi, '')
    .replace(/\b(the|a|an|service|repo|repository|team|project)\b/gi, ' ')
    .replace(/[?!.,]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function handleOrgLookup(text) {
  let query = text;
  let searchType = 'any';

  // 1. Ask Claude to extract the entity name
  try {
    const parsed = await completeJSON(text, { model: FAST_MODEL, system: EXTRACT_SYSTEM, maxTokens: 100 });
    if (parsed.query && parsed.query.length > 1) {
      query = parsed.query;
      searchType = parsed.type || 'any';
    }
  } catch {
    // continue with fallback
  }

  logger.debug({ query, searchType, original: text }, 'ORG_LOOKUP search');

  // 2. Try searches — with progressive fallback
  const result = await trySearch(query, searchType)
    // Fallback 1: strip question words from original text
    || await trySearch(stripQuestionWords(text), searchType)
    // Fallback 2: try each word in the query individually (handles "auth service" → try "auth" alone)
    || await trySearchTokens(query)
    || await trySearchTokens(stripQuestionWords(text));

  if (result) return result;

  // Nothing found — suggest alternatives
  const suggestions = getSuggestions(query);
  return {
    text: `I couldn't find anything matching *${query}* in the knowledge base.\n` +
      (suggestions.length > 0
        ? `Did you mean one of these?\n${suggestions.map(s => `• \`@contextbridge what does ${s} do\``).join('\n')}`
        : `_Try: \`@contextbridge who owns payments-service\` or \`@contextbridge what does auth-service do\`_`),
  };
}

async function trySearch(query, searchType = 'any') {
  if (!query || query.length < 2) return null;
  const db = getDb();

  if (searchType === 'repo' || searchType === 'any') {
    const repos = searchRepos(query, 3);
    if (repos.length > 0) return formatRepoResult(repos, query);
  }

  if (searchType === 'member' || searchType === 'any') {
    const members = searchMembers(query, 3);
    if (members.length > 0) return formatMemberResult(members, query);
  }

  // Direct team name/slug match
  if (searchType === 'team' || searchType === 'any') {
    const teams = db.prepare(`
      SELECT t.*, COUNT(r.id) AS repo_count
      FROM teams t LEFT JOIN repos r ON r.team_id = t.id
      WHERE lower(t.name) LIKE ? OR lower(t.slug) LIKE ? OR lower(t.description) LIKE ?
      GROUP BY t.id LIMIT 3
    `).all(`%${query.toLowerCase()}%`, `%${query.toLowerCase()}%`, `%${query.toLowerCase()}%`);
    if (teams.length > 0) return formatTeamResult(teams, query);
  }

  return null;
}

// Try each meaningful token from the query individually
async function trySearchTokens(query) {
  if (!query) return null;
  const tokens = query.split(/\s+/).filter(t => t.length > 3);
  for (const token of tokens) {
    const result = await trySearch(token, 'any');
    if (result) return result;
  }
  return null;
}

// Return a few repo names as suggestions when nothing matches
function getSuggestions(query) {
  const db = getDb();
  try {
    return db.prepare('SELECT name FROM repos LIMIT 4').all().map(r => r.name);
  } catch { return []; }
}

function formatRepoResult(repos, query) {
  const top = repos[0];
  const otherMatches = repos.slice(1);
  const db = getDb();

  // Fetch team lead
  const lead = top.team_id ? db.prepare(`
    SELECT m.display_name, m.slack_user_id, m.role
    FROM members m
    JOIN teams t ON t.lead_user_id = m.id
    WHERE t.id = ?
  `).get(top.team_id) : null;

  // Fetch team members (up to 4, excluding lead)
  const members = top.team_id ? db.prepare(`
    SELECT m.display_name, m.slack_user_id, m.role
    FROM members m
    JOIN team_members tm ON tm.member_id = m.id
    JOIN teams t ON t.id = tm.team_id
    WHERE tm.team_id = ? AND m.id != COALESCE((SELECT lead_user_id FROM teams WHERE id = ?), '')
    LIMIT 4
  `).all(top.team_id, top.team_id) : [];

  const leadText = lead
    ? (lead.slack_user_id ? `<@${lead.slack_user_id}>` : lead.display_name) + ' _(lead)_'
    : '_Unknown_';

  const membersText = members.length > 0
    ? members.map(m => m.slack_user_id ? `<@${m.slack_user_id}>` : m.display_name).join('  ·  ')
    : '_No other members_';

  const blocks = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*:mag: \`${top.name}\`*\n${top.ai_summary || top.description || '_No summary available_'}`,
      },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Owning Team:*\n${top.team_name ? `${top.slack_channel_id ? `<#${top.slack_channel_id}>` : `#${top.team_slug || top.team_name}`} (${top.team_name})` : '_Unknown_'}` },
        { type: 'mrkdwn', text: `*Team Lead:*\n${leadText}` },
        { type: 'mrkdwn', text: `*Language:*\n${top.language || '_Unknown_'}` },
        { type: 'mrkdwn', text: `*GitHub:*\n<${top.github_url}|${top.full_name}>` },
      ],
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Team Members:*\n${membersText}`,
      },
    },
  ];

  // API endpoints
  const endpoints = (() => {
    try { return JSON.parse(top.api_surface || '[]'); } catch { return []; }
  })();
  if (endpoints.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*API Endpoints (${endpoints.length}):*\n` +
          endpoints.slice(0, 4).map(e => `\`${e.method} ${e.path}\` — ${e.description}`).join('\n') +
          (endpoints.length > 4 ? `\n_...and ${endpoints.length - 4} more_` : ''),
      },
    });
  }

  if (otherMatches.length > 0) {
    blocks.push({
      type: 'context',
      elements: [{
        type: 'mrkdwn',
        text: `*Also matched:* ${otherMatches.map(r => `\`${r.name}\` (${r.team_name || 'unknown team'})`).join(' · ')}`,
      }],
    });
  }

  blocks.push({ type: 'divider' });
  blocks.push({
    type: 'context',
    elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · Knowledge Base_' }],
  });

  return { text: `Found repo: ${top.name}`, blocks };
}

function formatMemberResult(members, query) {
  const top = members[0];
  const blocks = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*:bust_in_silhouette: Found: ${top.display_name}*`,
      },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Slack:*\n${top.slack_user_id ? `<@${top.slack_user_id}>` : top.slack_handle || '_Unknown_'}` },
        { type: 'mrkdwn', text: `*Team:*\n${top.team_name ? `<#${top.slack_channel_id}> (${top.team_name})` : '_Unknown_'}` },
        { type: 'mrkdwn', text: `*Role:*\n${top.role || '_Not set_'}` },
        { type: 'mrkdwn', text: `*GitHub:*\n\`${top.github_login}\`` },
      ],
    },
    {
      type: 'context',
      elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · Knowledge Base_' }],
    },
  ];
  return { text: `Found member: ${top.display_name}`, blocks };
}

function formatTeamResult(teams, query) {
  const top = teams[0];
  const db = getDb();

  // Fetch this team's repos
  const repos = db.prepare('SELECT name, github_url FROM repos WHERE team_id = ? LIMIT 6').all(top.id);
  const members = db.prepare(`
    SELECT m.display_name, m.role, m.slack_user_id FROM members m
    JOIN team_members tm ON tm.member_id = m.id
    WHERE tm.team_id = ?
    LIMIT 6
  `).all(top.id);

  const blocks = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*:busts_in_silhouette: Found: ${top.name}*\n${top.description || '_No description_'}`,
      },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*Slack Channel:*\n${top.slack_channel_id ? `<#${top.slack_channel_id}>` : '_Unknown_'}` },
        { type: 'mrkdwn', text: `*Repos owned:*\n${top.repo_count}` },
      ],
    },
  ];

  if (repos.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Repositories:*\n${repos.map(r => `• <${r.github_url}|\`${r.name}\`>`).join('\n')}`,
      },
    });
  }

  if (members.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Members:*\n${members.map(m => `• ${m.slack_user_id ? `<@${m.slack_user_id}>` : m.display_name} ${m.role ? `_(${m.role})_` : ''}`).join('\n')}`,
      },
    });
  }

  blocks.push({
    type: 'context',
    elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · Knowledge Base_' }],
  });

  return { text: `Found team: ${top.name}`, blocks };
}

module.exports = { handleOrgLookup };
