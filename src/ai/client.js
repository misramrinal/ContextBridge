// Shared AI client — single instance used across all features
// Supports Qualcomm proxy (ANTHROPIC_BASE_URL + ANTHROPIC_AUTH_TOKEN) or direct API key
const Anthropic = require('@anthropic-ai/sdk');
const config = require('../config');
const logger = require('../utils/logger');

const hasProxy = config.ANTHROPIC_BASE_URL && config.ANTHROPIC_AUTH_TOKEN;

const anthropic = hasProxy
  ? new Anthropic({
      baseURL: config.ANTHROPIC_BASE_URL,
      apiKey: 'unused',
      defaultHeaders: { Authorization: `Bearer ${config.ANTHROPIC_AUTH_TOKEN}` },
    })
  : config.ANTHROPIC_API_KEY && config.ANTHROPIC_API_KEY.startsWith('sk-ant-')
    ? new Anthropic({ apiKey: config.ANTHROPIC_API_KEY })
    : null;

if (!anthropic) {
  logger.warn('No Anthropic credentials — AI features disabled');
}

// Fast model for intent classification, slot-filling
const FAST_MODEL = 'claude-haiku-4-5-20251001';
// Smart model for repo analysis, impact analysis, entity extraction
const SMART_MODEL = 'claude-sonnet-4-6';

async function complete(prompt, { model = SMART_MODEL, maxTokens = 1024, system } = {}) {
  if (!anthropic) throw new Error('Anthropic client not configured');

  const messages = [{ role: 'user', content: prompt }];
  const params = { model, max_tokens: maxTokens, messages };
  if (system) params.system = system;

  const response = await anthropic.messages.create(params);
  const text = response.content[0].text.trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return text;
}

async function completeJSON(prompt, opts = {}) {
  const text = await complete(prompt, { ...opts, maxTokens: opts.maxTokens || 2048 });
  try {
    return JSON.parse(text);
  } catch {
    // Try extracting JSON from response if wrapped in prose
    const match = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (match) return JSON.parse(match[0]);
    throw new Error(`Claude did not return valid JSON: ${text.slice(0, 200)}`);
  }
}

module.exports = { anthropic, complete, completeJSON, FAST_MODEL, SMART_MODEL };
