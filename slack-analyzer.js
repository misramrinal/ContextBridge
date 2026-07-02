const TOKEN = "xoxb-11464115854598-11460070056627-ginpgCPGmrvK1rZzvV8uJH62";
const TEAM_ID = "T0BDN3DR4HL";
const REPORT_CHANNEL = "C0BD8MN03QX"; // #general — where the report is posted

const headers = {
  Authorization: `Bearer ${TOKEN}`,
  "Content-Type": "application/json",
};

async function api(endpoint, params = {}) {
  const url = new URL(`https://slack.com/api/${endpoint}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, { headers });
  const data = await res.json();
  if (!data.ok) throw new Error(`${endpoint} failed: ${data.error}`);
  return data;
}

async function postMessage(channel, text) {
  const res = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers,
    body: JSON.stringify({ channel, text }),
  });
  return res.json();
}

async function joinChannel(channelId) {
  const res = await fetch("https://slack.com/api/conversations.join", {
    method: "POST",
    headers,
    body: JSON.stringify({ channel: channelId }),
  });
  return res.json();
}

// ---------- processing helpers ----------

function countWords(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 3); // skip short words
}

const STOP_WORDS = new Set([
  "that", "this", "with", "have", "from", "they", "will", "been",
  "were", "what", "when", "your", "just", "like", "some", "also",
  "more", "than", "into", "then", "here", "there", "would", "could",
]);

function topN(map, n = 5) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `  • ${k}: ${v}`)
    .join("\n");
}

function processMessages(messages, members) {
  const userMessageCount = new Map();
  const wordFreq = new Map();
  let totalMessages = 0;
  let botMessages = 0;
  let totalWords = 0;

  for (const msg of messages) {
    if (msg.subtype) continue; // skip join/leave/etc
    if (msg.bot_id) { botMessages++; continue; }

    totalMessages++;
    const userId = msg.user || "unknown";
    userMessageCount.set(userId, (userMessageCount.get(userId) || 0) + 1);

    const words = countWords(msg.text || "");
    totalWords += words.length;
    for (const word of words) {
      if (!STOP_WORDS.has(word)) {
        wordFreq.set(word, (wordFreq.get(word) || 0) + 1);
      }
    }
  }

  // resolve user IDs to names
  const namedCount = new Map();
  for (const [uid, count] of userMessageCount) {
    const name = members[uid]?.name || uid;
    namedCount.set(name, count);
  }

  return { totalMessages, botMessages, totalWords, namedCount, wordFreq };
}

// ---------- main ----------

async function main() {
  console.log("Fetching workspace members...");
  const { members } = await api("users.list", { team_id: TEAM_ID });
  const memberMap = Object.fromEntries(members.map((m) => [m.id, m]));

  console.log("Fetching channels...");
  const { channels } = await api("conversations.list", {
    team_id: TEAM_ID,
    types: "public_channel",
    exclude_archived: "true",
    limit: "200",
  });

  const report = [];
  const globalWordFreq = new Map();
  const globalUserCount = new Map();
  let grandTotalMessages = 0;

  for (const channel of channels) {
    console.log(`Processing #${channel.name}...`);

    // join if needed
    await joinChannel(channel.id);

    // fetch last 100 messages
    let messages = [];
    try {
      const history = await api("conversations.history", {
        channel: channel.id,
        limit: "100",
      });
      messages = history.messages || [];
    } catch (e) {
      console.warn(`  Skipping #${channel.name}: ${e.message}`);
      continue;
    }

    const stats = processMessages(messages, memberMap);
    grandTotalMessages += stats.totalMessages;

    // merge into global maps
    for (const [w, c] of stats.wordFreq) globalWordFreq.set(w, (globalWordFreq.get(w) || 0) + c);
    for (const [u, c] of stats.namedCount) globalUserCount.set(u, (globalUserCount.get(u) || 0) + c);

    const topUser = [...stats.namedCount.entries()].sort((a, b) => b[1] - a[1])[0];

    report.push(
      `*#${channel.name}* (${channel.num_members} members)\n` +
      `  Messages: ${stats.totalMessages} human | ${stats.botMessages} bot\n` +
      `  Words: ${stats.totalWords}\n` +
      (topUser ? `  Most active: ${topUser[0]} (${topUser[1]} msgs)\n` : "") +
      `  Top words:\n${topN(stats.wordFreq, 3)}`
    );
  }

  // build final report
  const summaryText =
    `*Slack Workspace Analysis Report*\n` +
    `Workspace: ${TEAM_ID} | Channels analyzed: ${channels.length}\n` +
    `Total human messages (last 100/channel): ${grandTotalMessages}\n\n` +
    `*Top Users Across All Channels:*\n${topN(globalUserCount, 5)}\n\n` +
    `*Top Words Across All Channels:*\n${topN(globalWordFreq, 10)}\n\n` +
    `━━━━━━━━━━━━━━━━━━━━━━━━\n` +
    `*Per-Channel Breakdown:*\n\n` +
    report.join("\n\n");

  console.log("\n--- REPORT ---\n");
  console.log(summaryText);
  console.log("\nPosting report to #general...");

  // Slack has a 4000 char limit per message — split if needed
  const LIMIT = 3900;
  const chunks = [];
  let current = "";
  for (const line of summaryText.split("\n")) {
    if ((current + line).length > LIMIT) {
      chunks.push(current);
      current = "";
    }
    current += line + "\n";
  }
  if (current) chunks.push(current);

  for (const chunk of chunks) {
    const result = await postMessage(REPORT_CHANNEL, chunk);
    if (!result.ok) console.error("Post failed:", result.error);
  }

  console.log("Done.");
}

main().catch(console.error);
