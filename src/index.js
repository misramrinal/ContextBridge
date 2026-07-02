require('./slack/handlers/mention'); // register event handlers
require('./slack/handlers/actions'); // register button action handlers

const app = require('./slack/app');
const { getDb } = require('./db/sqlite');
const { loadFromDb, getStats } = require('./cache/orgTopology');
const { bootstrap, startCronJobs } = require('./ingestion/bootstrap');
const { createWebhookServer } = require('./webhooks/githubWebhook');
const config = require('./config');
const logger = require('./utils/logger');

async function main() {
  // 1. Initialize SQLite
  logger.info('Initializing database...');
  getDb();
  logger.info('Database ready');

  // 2. Bootstrap knowledge base — pass Slack client for team channel creation
  await bootstrap(app.client);

  // 3. Reload in-memory topology cache after bootstrap
  loadFromDb();
  const stats = getStats();
  logger.info(stats, 'Org topology loaded');

  // 4. Start background cron jobs
  startCronJobs();

  // 5. Start Slack bot
  await app.start();
  logger.info('ContextBridge is running — bot connected to Slack via Socket Mode');

  // 6. Start GitHub webhook server (also exposes /test/breaking-change for local testing)
  const webhookServer = createWebhookServer(app.client);
  webhookServer.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, 'Webhook server listening');
  });
}

main().catch((err) => {
  logger.error({ err: err.message, stack: err.stack }, 'Fatal startup error');
  process.exit(1);
});

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down...');
  await app.stop();
  require('./db/sqlite').closeDb();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down...');
  await app.stop();
  require('./db/sqlite').closeDb();
  process.exit(0);
});
