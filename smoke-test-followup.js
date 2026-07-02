// smoke-test-followup.js — validates conversation context + follow-up logic without Slack
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'warn';
process.env.DB_PATH = ':memory:';
require('dotenv').config();

const { setContext, getContext, flattenBlocksToText } = require('./src/cache/conversationContext');

let passed = 0, failed = 0;
function check(label, fn) {
  try {
    const result = fn();
    console.log(`  PASS  ${label}`);
    if (result !== undefined) console.log(`        └─ ${JSON.stringify(result)}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${label}\n        └─ ${err.message}`);
    failed++;
  }
}

console.log('\nConversation Context Smoke Test\n');

check('flattenBlocksToText handles plain text response', () => {
  const out = flattenBlocksToText({ text: 'hello world' });
  if (out !== 'hello world') throw new Error(`got: ${out}`);
  return out;
});

check('flattenBlocksToText extracts section text from blocks', () => {
  const out = flattenBlocksToText({
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: 'Broadcast sent to 2 channels: <#C111> (Team A), <#C222> (Team B)' } },
    ],
  });
  if (!out.includes('C111') || !out.includes('C222')) throw new Error(`got: ${out}`);
  return out;
});

check('setContext + getContext round-trips', () => {
  setContext('C_TEST_1', { question: 'who owns auth?', responseText: 'Team Identity owns auth-service' });
  const ctx = getContext('C_TEST_1');
  if (!ctx || ctx.question !== 'who owns auth?') throw new Error('context not stored/retrieved correctly');
  return ctx;
});

check('getContext returns null for unknown channel', () => {
  const ctx = getContext('C_NEVER_SET');
  if (ctx !== null) throw new Error('expected null');
  return 'null as expected';
});

check('setContext merges instead of fully overwriting on repeated calls', () => {
  setContext('C_TEST_2', { question: 'q1', responseText: 'r1' });
  setContext('C_TEST_2', { question: 'q2', responseText: 'r2' });
  const ctx = getContext('C_TEST_2');
  if (ctx.question !== 'q2' || ctx.responseText !== 'r2') throw new Error('latest values did not win');
  return ctx;
});

console.log(`\n${'─'.repeat(40)}`);
console.log(`Results: ${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
