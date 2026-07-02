// tests/intentClassifier.test.js — tests intent classification with real Claude API
// Env stubs are set in jest.globalSetup.js; ANTHROPIC_API_KEY read from .env
// Live API tests are skipped automatically if the key is a placeholder

const { classifyIntent, INTENTS } = require('../src/ai/intentClassifier');

const hasRealApiKey = (
  process.env.ANTHROPIC_API_KEY &&
  process.env.ANTHROPIC_API_KEY.startsWith('sk-ant-') &&
  process.env.ANTHROPIC_API_KEY.length > 40 &&
  !process.env.ANTHROPIC_API_KEY.includes('placeholder') &&
  !process.env.ANTHROPIC_API_KEY.includes('test-key')
);

// Structural tests — always run, no API key needed
describe('IntentClassifier — structure', () => {
  test('INTENTS list contains all expected values', () => {
    expect(INTENTS).toContain('INCIDENT_COMMAND');
    expect(INTENTS).toContain('CHANGE_IMPACT');
    expect(INTENTS).toContain('EXPERTISE_FINDER');
    expect(INTENTS).toContain('RFC_ROUTING');
    expect(INTENTS).toContain('KICKOFF_ASSISTANT');
    expect(INTENTS).toContain('ORG_LOOKUP');
    expect(INTENTS).toContain('UNKNOWN');
    expect(INTENTS.length).toBe(7);
  });
});

// Live API tests — only run when ANTHROPIC_API_KEY is present
const describeIfKey = hasRealApiKey ? describe : describe.skip;

describeIfKey('IntentClassifier — live API (requires ANTHROPIC_API_KEY)', () => {
  jest.setTimeout(20000);

  test('classifies incident command correctly', async () => {
    const result = await classifyIntent('incident: auth service is returning 503');
    expect(result.intent).toBe('INCIDENT_COMMAND');
    expect(result.confidence).toBeGreaterThan(0.7);
  });

  test('classifies expertise finder correctly', async () => {
    const result = await classifyIntent('who knows Kafka consumer groups best in our org?');
    expect(result.intent).toBe('EXPERTISE_FINDER');
    expect(result.confidence).toBeGreaterThan(0.7);
  });

  test('classifies change impact correctly', async () => {
    const result = await classifyIntent('analyze the blast radius of changing the UserProfile API response schema');
    expect(result.intent).toBe('CHANGE_IMPACT');
    expect(result.confidence).toBeGreaterThan(0.7);
  });

  test('classifies org lookup correctly', async () => {
    const result = await classifyIntent('who owns the payments service?');
    expect(result.intent).toBe('ORG_LOOKUP');
    expect(result.confidence).toBeGreaterThan(0.7);
  });

  test('classifies kickoff assistant correctly', async () => {
    const result = await classifyIntent(
      "I'm building a real-time notification system that hooks into payments and user profiles — who do I need to involve?"
    );
    expect(result.intent).toBe('KICKOFF_ASSISTANT');
    expect(result.confidence).toBeGreaterThan(0.7);
  });

  test('always returns a valid intent enum value', async () => {
    const result = await classifyIntent('some completely random text');
    expect(INTENTS).toContain(result.intent);
  });

  test('handles short/greeting text gracefully', async () => {
    const result = await classifyIntent('hi');
    expect(result.intent).toBeDefined();
    expect(INTENTS).toContain(result.intent);
  });
});
