const { z } = require('zod');
require('dotenv').config();

const configSchema = z.object({
  // Slack — required
  SLACK_BOT_TOKEN: z.string().startsWith('xoxb-', { message: 'SLACK_BOT_TOKEN must start with xoxb-' }),
  SLACK_APP_TOKEN: z.string().startsWith('xapp-', { message: 'SLACK_APP_TOKEN must start with xapp-' }),
  SLACK_SIGNING_SECRET: z.string().min(1),
  SLACK_TEAM_ID: z.string().startsWith('T', { message: 'SLACK_TEAM_ID must start with T' }),

  // Anthropic — use proxy vars if available, fallback to direct API key
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_BASE_URL: z.string().optional(),
  ANTHROPIC_AUTH_TOKEN: z.string().optional(),

  // Database
  DB_PATH: z.string().default('./contextbridge.db'),

  // Optional — GitHub
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_ORG: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),

  // Optional — Qdrant
  QDRANT_URL: z.string().default('http://localhost:6333'),

  // Optional — Voyage AI
  VOYAGE_API_KEY: z.string().optional(),

  // Optional — PagerDuty / Notion / Google / Confluence
  PAGERDUTY_API_KEY: z.string().optional(),
  NOTION_API_KEY: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_KEY_PATH: z.string().optional(),
  CONFLUENCE_BASE_URL: z.string().optional(),
  CONFLUENCE_USER: z.string().optional(),
  CONFLUENCE_API_TOKEN: z.string().optional(),

  // App
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error']).default('info'),
  PORT: z.coerce.number().default(3001),
  // Ingestion — how many repos to process in parallel
  INGEST_CONCURRENCY: z.coerce.number().default(5),
  // Seed demo data if no GitHub token (for testing)
  SEED_DEMO_DATA: z.string().optional(),
});

let config;
try {
  config = configSchema.parse(process.env);
} catch (err) {
  // Zod v4 uses .issues; v3 used .errors
  const issues = err.issues || err.errors || [];
  const missing = issues.map(e => `  ${e.path.join('.')}: ${e.message}`).join('\n');
  console.error(`\n[ContextBridge] Config validation failed:\n${missing}\n`);
  process.exit(1);
}

module.exports = config;
