// smoke-test.js — validates all Phase 1 modules initialize correctly
// Run with: node smoke-test.js
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.DB_PATH = ':memory:';

require('dotenv').config();

// Stub placeholders if not set
if (!process.env.SLACK_BOT_TOKEN || process.env.SLACK_BOT_TOKEN.includes('REPLACE_ME')) {
  process.env.SLACK_BOT_TOKEN = 'xoxb-smoke-test-token-123456789';
}
if (!process.env.SLACK_APP_TOKEN || process.env.SLACK_APP_TOKEN.includes('REPLACE_ME')) {
  process.env.SLACK_APP_TOKEN = 'xapp-smoke-test-token-123456789';
}
if (!process.env.SLACK_SIGNING_SECRET || process.env.SLACK_SIGNING_SECRET === 'REPLACE_ME') {
  process.env.SLACK_SIGNING_SECRET = 'smoke-test-signing-secret-abc123';
}
if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'REPLACE_ME') {
  process.env.ANTHROPIC_API_KEY = 'sk-ant-smoke-test-placeholder-key';
}

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    const result = fn();
    console.log(`  PASS  ${label}`);
    if (result !== undefined) console.log(`        └─ ${JSON.stringify(result)}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${label}`);
    console.error(`        └─ ${err.message}`);
    failed++;
  }
}

console.log('\nContextBridge Phase 1 Smoke Test\n');

// 1. Config
console.log('[1] Config module');
check('loads without error', () => {
  const cfg = require('./src/config');
  return { DB_PATH: cfg.DB_PATH, TEAM_ID: cfg.SLACK_TEAM_ID, ENV: cfg.NODE_ENV };
});

// 2. Logger
console.log('\n[2] Logger module');
check('loads without error', () => {
  const logger = require('./src/utils/logger');
  return { level: logger.level };
});

// 3. SQLite
console.log('\n[3] SQLite module');
const { getDb, closeDb } = require('./src/db/sqlite');
let db;
check('initializes DB without error', () => {
  db = getDb();
  return 'ok';
});
check('all required tables exist', () => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r => r.name);
  const required = ['orgs', 'teams', 'members', 'repos', 'repo_api_endpoints', 'service_dependencies',
    'expertise_scores', 'ingestion_runs', 'webhook_events', 'incidents'];
  const missing = required.filter(t => !tables.includes(t));
  if (missing.length > 0) throw new Error(`Missing tables: ${missing.join(', ')}`);
  return `${tables.length} tables created`;
});
check('can write and read a row', () => {
  const now = Date.now();
  db.prepare('INSERT INTO orgs (id, name, github_url, created_at, updated_at) VALUES (?,?,?,?,?)')
    .run('smoke-org', 'Smoke Test Org', 'https://github.com/smoke', now, now);
  const row = db.prepare('SELECT name FROM orgs WHERE id = ?').get('smoke-org');
  if (!row || row.name !== 'Smoke Test Org') throw new Error('Row read/write mismatch');
  return row.name;
});

// 4. OrgTopology Cache
console.log('\n[4] OrgTopology cache');
const { loadFromDb, getStats, getTeamByChannel, getTeamByRepo } = require('./src/cache/orgTopology');
check('loads from DB without error', () => {
  loadFromDb();
  return getStats();
});
check('getTeamByChannel returns null for unknown channel', () => {
  const result = getTeamByChannel('C999UNKNOWN');
  if (result !== null) throw new Error('Expected null');
  return 'null as expected';
});
check('getTeamByRepo returns null for unknown repo', () => {
  const result = getTeamByRepo('unknown/repo');
  if (result !== null) throw new Error('Expected null');
  return 'null as expected';
});

// 5. Intent classifier structure
console.log('\n[5] Intent classifier');
check('loads and exports INTENTS array', () => {
  const { INTENTS } = require('./src/ai/intentClassifier');
  if (!Array.isArray(INTENTS) || INTENTS.length !== 7) throw new Error(`Expected 7 intents, got ${INTENTS.length}`);
  return INTENTS;
});

// 6. Slack app module (structure only — does not connect)
console.log('\n[6] Slack app module');
check('loads without error', () => {
  const app = require('./src/slack/app');
  if (!app) throw new Error('App is falsy');
  return 'Bolt App instance created';
});

closeDb();

// Summary
console.log(`\n${'─'.repeat(40)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed === 0) {
  console.log('All Phase 1 modules are working correctly.\n');
  process.exit(0);
} else {
  console.log('Some checks failed — see errors above.\n');
  process.exit(1);
}
