const app = require('../app');
const { classifyIntent } = require('../../ai/intentClassifier');
const { handleOrgLookup } = require('../../features/orgLookup');
const { handleIncidentCommand } = require('../../features/incidentCommand');
const { handleChangeImpact } = require('../../features/changeImpactAnalyzer');
const { handleExpertiseFinder } = require('../../features/expertiseFinder');
const { handleRfcRouting } = require('../../features/rfcRouter');
const { handleKickoffAssistant } = require('../../features/kickoffAssistant');
const { handleFollowUp } = require('../../features/followUp');
const { setContext, getContext, flattenBlocksToText } = require('../../cache/conversationContext');
const logger = require('../../utils/logger');

// Feature handlers — all 6 features are now live (Phases 2-5)
async function dispatch(event, classification) {
  const text = event._cleanText || event.text;
  switch (classification.intent) {
    case 'ORG_LOOKUP':
      return handleOrgLookup(text);

    case 'INCIDENT_COMMAND':
      return handleIncidentCommand(text, event);

    case 'CHANGE_IMPACT':
      return handleChangeImpact(text);

    case 'EXPERTISE_FINDER':
      return handleExpertiseFinder(text);

    case 'RFC_ROUTING':
      return handleRfcRouting(text);

    case 'KICKOFF_ASSISTANT':
      return handleKickoffAssistant(text);

    case 'GREETING':
      return {
        text: `Hi <@${event.user}>! :wave: What do you need help with?\n` +
          `You can ask me things like:\n` +
          `• \`who owns <service>\` — team & repo lookup\n` +
          `• \`incident: <service> <error>\` — incident triage\n` +
          `• \`who knows <topic>\` — expertise finder\n` +
          `• \`analyze impact of changing <api>\` — blast radius\n` +
          `• \`review this RFC: <text or doc URL>\` — stakeholder analysis\n` +
          `• \`I'm building <project description>\` — kickoff assistant`,
      };

    default:
      return {
        text: `I'm not sure what you're asking. Try one of these:\n` +
          `• \`@contextbridge who owns <service>\` — team & repo lookup\n` +
          `• \`@contextbridge what does <service> do\` — service summary\n` +
          `• \`@contextbridge incident: <service> <error>\` — incident triage\n` +
          `• \`@contextbridge who knows <topic>\` — expertise finder\n` +
          `• \`@contextbridge analyze impact of changing <api>\` — blast radius\n` +
          `• \`@contextbridge review this RFC: <text or doc URL>\` — stakeholder analysis\n` +
          `• \`@contextbridge I'm building <project description>\` — kickoff assistant`,
      };
  }
}

function cleanText(text) {
  return text.replace(/<@[A-Z0-9]+>/gi, '').trim();
}

// Heuristic: does this message look like a follow-up referring back to the last answer,
// rather than a fresh, self-contained question? Cheap word-based check — no extra AI call.
const FOLLOW_UP_HINTS = /\b(which|those|that|these|this|it|they|them|why|how many|what about|and (the|who|which))\b/i;
function looksLikeFollowUp(text) {
  const wordCount = text.trim().split(/\s+/).length;
  return wordCount <= 12 && FOLLOW_UP_HINTS.test(text);
}

app.event('app_mention', async ({ event, client }) => {
  const text = cleanText(event.text);
  logger.info({ channel: event.channel, user: event.user, text }, 'Mention received');

  let thinkingMsg;
  try {
    thinkingMsg = await client.chat.postMessage({
      channel: event.channel,
      text: '_Thinking..._',
    });
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to post thinking message');
    return;
  }

  try {
    // Conversation memory: if this looks like a follow-up and we have recent context
    // for this channel, answer it grounded on the previous response instead of
    // running fresh intent classification. Context is per-channel (the bot posts
    // directly in-channel, not in threads), so a rapid follow-up from a *different*
    // user in a busy channel could pick up someone else's context — acceptable
    // tradeoff for a lightweight memory layer, not a full multi-user dialogue state.
    const priorContext = getContext(event.channel);
    let response;

    if (priorContext && looksLikeFollowUp(text)) {
      logger.info({ channel: event.channel }, 'Treating mention as a follow-up to prior context');
      response = await handleFollowUp(text, priorContext);
    } else {
      const classification = await classifyIntent(text);
      logger.info({ intent: classification.intent, confidence: classification.confidence }, 'Intent classified');
      response = await dispatch({ ...event, _cleanText: text }, classification);
    }

    // Store this exchange as context for a possible follow-up next
    setContext(event.channel, {
      question: text,
      responseText: flattenBlocksToText(response),
    });

    await client.chat.update({
      channel: event.channel,
      ts: thinkingMsg.message.ts,
      text: response.text || '',
      blocks: response.blocks || undefined,
    });
  } catch (err) {
    logger.error({ err: err.message, stack: err.stack }, 'Error handling mention');
    try {
      await client.chat.update({
        channel: event.channel,
        ts: thinkingMsg.message.ts,
        text: `Sorry, something went wrong: \`${err.message}\``,
      });
    } catch (updateErr) {
      logger.error({ err: updateErr.message }, 'Failed to update error message');
    }
  }
});

module.exports = {};
