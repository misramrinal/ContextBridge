const Anthropic = require('@anthropic-ai/sdk');
const config = require('../config');
const logger = require('../utils/logger');

// Support both direct Anthropic API and proxied endpoints (e.g. Qualcomm internal gateway)
const hasProxy = config.ANTHROPIC_BASE_URL && config.ANTHROPIC_AUTH_TOKEN;
const hasDirectKey = config.ANTHROPIC_API_KEY &&
  config.ANTHROPIC_API_KEY.startsWith('sk-ant-') &&
  !config.ANTHROPIC_API_KEY.includes('REPLACE_ME');

let client = null;
if (hasProxy) {
  client = new Anthropic({
    baseURL: config.ANTHROPIC_BASE_URL,
    apiKey: 'unused',          // SDK requires a non-empty string; the proxy uses the auth token instead
    defaultHeaders: {
      'Authorization': `Bearer ${config.ANTHROPIC_AUTH_TOKEN}`,
    },
  });
  logger.info({ baseURL: config.ANTHROPIC_BASE_URL }, 'Anthropic client using proxy');
} else if (hasDirectKey) {
  client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });
  logger.info('Anthropic client using direct API key');
} else {
  logger.warn('No Anthropic credentials configured — intent classification disabled');
}

const INTENTS = [
  'INCIDENT_COMMAND',     // "incident: auth service 503"
  'CHANGE_IMPACT',        // "analyze impact of changing X" / "blast radius"
  'EXPERTISE_FINDER',     // "who knows kafka" / "who is best at X"
  'RFC_ROUTING',          // "review this RFC [url]" / "who should review"
  'KICKOFF_ASSISTANT',    // "I'm building X and need to coordinate"
  'ORG_LOOKUP',           // "who owns X" / "what does Y do" / "which team is responsible for Z"
  'GREETING',             // "hi" / "hello" / "hey there" / "thanks" / "good morning" — no actual request
  'UNKNOWN',
];

const SYSTEM_PROMPT = `You are an intent classifier for ContextBridge, an AI organizational knowledge agent for engineering teams.

Classify the user message into exactly one intent from this list:
${INTENTS.join(', ')}

Classification rules:
- INCIDENT_COMMAND: message contains "incident" keyword, describes a production outage/error, or asks who to contact urgently for a failing service
- CHANGE_IMPACT: message asks about impact, blast radius, who uses or consumes an API/service, what would break if X changes
- EXPERTISE_FINDER: message asks who knows, who is best at, who can help with, who wrote, or who has the most experience with a topic
- RFC_ROUTING: message contains a document URL (docs.google.com, notion.so, atlassian.net) or asks who should review/be stakeholder for something
- KICKOFF_ASSISTANT: describes a new project/feature being built and asks who to involve, coordinate with, or what already exists
- ORG_LOOKUP: simple ownership question — who owns, which team, what does this service do, find the repo for X
- GREETING: message is just a greeting, thanks, farewell, or small talk with no actual information request — "hi", "hello", "hey", "thanks", "good morning", "how are you", "bye"
- UNKNOWN: anything else that doesn't fit the above categories — unclear, off-topic, or ambiguous requests

Respond with JSON only — no explanation, no markdown:
{"intent": "INTENT_NAME", "confidence": 0.0-1.0, "extracted": "key phrase or entity from the message"}`;

async function classifyIntent(text) {
  if (!client) {
    logger.warn('No Anthropic client available — intent classification disabled, defaulting to UNKNOWN');
    return { intent: 'UNKNOWN', confidence: 0, extracted: text };
  }
  try {
    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 150,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: text }],
    });

    const raw = response.content[0].text.trim()
      .replace(/^```json\s*/i, '')  // strip opening ```json
      .replace(/^```\s*/i, '')      // strip opening ```
      .replace(/\s*```$/, '')       // strip closing ```
      .trim();
    const result = JSON.parse(raw);
    logger.debug({ intent: result.intent, confidence: result.confidence }, 'Intent classified');
    return result;
  } catch (err) {
    logger.warn({ err: err.message }, 'Intent classification failed, defaulting to UNKNOWN');
    return { intent: 'UNKNOWN', confidence: 0, extracted: text };
  }
}

module.exports = { classifyIntent, INTENTS };
