// Follow-up handler — answers a question using the previous bot response in the same thread
// as grounding context, instead of running a fresh intent-specific pipeline.
const { complete, FAST_MODEL } = require('../ai/client');
const logger = require('../utils/logger');

const SYSTEM_PROMPT = `You are ContextBridge, an AI org-knowledge Slack bot, answering a short follow-up
question about something you just told the user. You are given:
1. The user's ORIGINAL question
2. YOUR previous response (as plain text, flattened from Slack Block Kit)
3. The user's FOLLOW-UP question

Answer the follow-up using ONLY the information in your previous response. Be concise — 1-3 sentences,
Slack markdown OK (use *bold*, \`code\`, <#channel_id> for channel links, <@user_id> for user mentions
if those exact IDs appear in the previous response).

If the previous response does not contain enough information to answer the follow-up, say so plainly
and suggest the user ask a fresh question instead of guessing.`;

async function handleFollowUp(followUpText, context) {
  const { question, responseText } = context;

  try {
    const answer = await complete(
      `ORIGINAL QUESTION: ${question}\n\nYOUR PREVIOUS RESPONSE:\n${responseText}\n\nFOLLOW-UP QUESTION: ${followUpText}`,
      { model: FAST_MODEL, system: SYSTEM_PROMPT, maxTokens: 300 }
    );
    return { text: answer };
  } catch (err) {
    logger.warn({ err: err.message }, 'Follow-up answer generation failed');
    return { text: `I couldn't work out an answer to that follow-up — could you ask it as a fresh question?` };
  }
}

module.exports = { handleFollowUp };
