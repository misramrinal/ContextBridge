// Feature 4 — Expertise Finder
// Triggered by "who knows X", "who is best at X", "who can help with X"
// Ranks members by pre-computed expertise_scores (commit history topic tags).
const { getDb } = require('../db/sqlite');
const { complete, FAST_MODEL } = require('../ai/client');
const { orgTopology } = require('../cache/orgTopology');
const logger = require('../utils/logger');

const EXTRACT_SYSTEM = `Extract the technical topic or skill being asked about.
Strip phrasing like "who knows", "who is the expert on", "who is best at", "who can help with", "best person for".
Return ONLY the normalized single-word-or-short-phrase topic, lowercase, no punctuation, no explanation.
Examples:
"who knows Kafka consumer groups best?" → kafka
"who is the expert on payments and stripe?" → payments
"who can help with GraphQL schemas?" → graphql
"best person for react work" → react`;

async function extractTopic(text) {
  try {
    const result = await complete(text, { model: FAST_MODEL, system: EXTRACT_SYSTEM, maxTokens: 20 });
    return result.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim();
  } catch {
    // Fallback: strip common question words manually
    return text.toLowerCase()
      .replace(/who (knows|is the expert on|is best at|can help with)|best person for/gi, '')
      .replace(/[?!.,]/g, '')
      .trim();
  }
}

function findExperts(topic, limit = 3) {
  const db = getDb();

  // 1. Exact topic match
  let rows = db.prepare(`
    SELECT e.*, m.display_name, m.slack_user_id, m.slack_handle, m.team_id
    FROM expertise_scores e JOIN members m ON m.id = e.member_id
    WHERE e.topic = ?
    ORDER BY e.total_score DESC
    LIMIT ?
  `).all(topic, limit);

  if (rows.length > 0) return rows;

  // 2. Partial/LIKE match on topic (handles "consumer groups" → "kafka" style mismatches)
  rows = db.prepare(`
    SELECT e.*, m.display_name, m.slack_user_id, m.slack_handle, m.team_id
    FROM expertise_scores e JOIN members m ON m.id = e.member_id
    WHERE e.topic LIKE ? OR ? LIKE '%' || e.topic || '%'
    ORDER BY e.total_score DESC
    LIMIT ?
  `).all(`%${topic}%`, topic, limit);

  return rows;
}

// Fallback: if no expertise data, search which team's domain matches (via repo key_topics)
function findTeamsByDomain(topic) {
  const db = getDb();
  return db.prepare(`
    SELECT DISTINCT t.id, t.name, t.slack_channel_id
    FROM repos r JOIN teams t ON t.id = r.team_id
    WHERE r.description LIKE ? OR r.ai_summary LIKE ?
    LIMIT 3
  `).all(`%${topic}%`, `%${topic}%`);
}

async function generateRationale(expert, topic) {
  try {
    const rationale = await complete(
      `Write ONE short sentence (max 15 words) explaining why ${expert.display_name} is an expert on "${topic}", ` +
      `based on: ${expert.commit_count} commits, ${expert.review_count || 0} PR reviews. No quotes, no preamble.`,
      { model: FAST_MODEL, maxTokens: 40 }
    );
    return rationale.replace(/^["']|["']$/g, '');
  } catch {
    return `${expert.commit_count} commits related to ${topic}`;
  }
}

const medalEmoji = ['🥇', '🥈', '🥉'];

function buildExpertiseBlocks(topic, experts, rationales) {
  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: `🔎 Expertise: ${topic}` },
    },
  ];

  experts.forEach((expert, i) => {
    const nameLink = expert.slack_user_id ? `<@${expert.slack_user_id}>` : expert.display_name;
    const team = orgTopology.teams.get(expert.team_id);
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `${medalEmoji[i] || '▫️'} *${nameLink}* ${team ? `(${team.name})` : ''}\n` +
          `${expert.commit_count} commits` + (expert.review_count ? ` · ${expert.review_count} PR reviews` : '') + `\n` +
          `_${rationales[i]}_`,
      },
    });
  });

  const primaryExpert = experts[0];
  const primaryTeam = orgTopology.teams.get(primaryExpert.team_id);
  blocks.push({
    type: 'actions',
    elements: [
      ...(primaryExpert.slack_user_id
        ? [{ type: 'button', text: { type: 'plain_text', text: `DM ${primaryExpert.display_name.split(' ')[0]}` }, action_id: 'dm_expert', value: primaryExpert.slack_user_id }]
        : []),
      ...(primaryTeam?.slack_channel_id
        ? [{ type: 'button', text: { type: 'plain_text', text: `Ask in #${primaryTeam.slug || primaryTeam.name}` }, action_id: 'noop_ask_channel', value: primaryTeam.slack_channel_id }]
        : []),
    ],
  });

  blocks.push({ type: 'divider' });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: '_Powered by ContextBridge · Expertise Finder_' }] });

  return blocks;
}

async function handleExpertiseFinder(text) {
  const topic = await extractTopic(text);
  if (!topic) {
    return { text: `I couldn't identify a topic in your question. Try \`@contextbridge who knows Kafka best?\`` };
  }

  logger.debug({ topic }, 'Expertise finder topic extracted');

  const experts = findExperts(topic, 3);

  if (experts.length === 0) {
    // Fallback to team-domain match
    const teams = findTeamsByDomain(topic);
    if (teams.length > 0) {
      return {
        text: `No individual expertise data for *${topic}* yet, but these teams work in that domain:\n` +
          teams.map(t => `• ${t.slack_channel_id ? `<#${t.slack_channel_id}>` : t.name}`).join('\n'),
      };
    }
    return { text: `I couldn't find anyone with expertise in *${topic}* in the knowledge base yet.` };
  }

  const rationales = await Promise.all(experts.map(e => generateRationale(e, topic)));
  const blocks = buildExpertiseBlocks(topic, experts, rationales);

  return { text: `Top experts on ${topic}: ${experts.map(e => e.display_name).join(', ')}`, blocks };
}

module.exports = { handleExpertiseFinder, findExperts, extractTopic };
