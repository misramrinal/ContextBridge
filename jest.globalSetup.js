// jest.globalSetup.js — runs before any test file; sets env stubs so config validation passes
require('dotenv').config();

module.exports = async function () {
  // Only stub values that are still placeholders — don't override real values from .env
  if (!process.env.SLACK_BOT_TOKEN || process.env.SLACK_BOT_TOKEN.includes('REPLACE_ME')) {
    process.env.SLACK_BOT_TOKEN = 'xoxb-test-token-123456789';
  }
  if (!process.env.SLACK_APP_TOKEN || process.env.SLACK_APP_TOKEN.includes('REPLACE_ME')) {
    process.env.SLACK_APP_TOKEN = 'xapp-test-token-123456789';
  }
  if (!process.env.SLACK_SIGNING_SECRET || process.env.SLACK_SIGNING_SECRET === 'REPLACE_ME') {
    process.env.SLACK_SIGNING_SECRET = 'test-signing-secret-abc123';
  }
  if (!process.env.SLACK_TEAM_ID) {
    process.env.SLACK_TEAM_ID = 'T0BDN3DR4HL';
  }
  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'REPLACE_ME') {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-test-key-placeholder';
  }
  process.env.DB_PATH = ':memory:';
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'error';
};
