// Bootstrap — runs on startup to ensure the knowledge base is populated
const cron = require('node-cron');
const { hasToken } = require('../github/client');
const { ingestOrgTopology } = require('./orgIngestion');
const { syncSlackMembers } = require('./slackSync');
const { indexAllRepos } = require('./repoIndexer');
const { buildExpertiseIndex } = require('./expertiseIndexer');
const { seedDemoData, createTeamChannels } = require('./seedData');
const { loadFromDb } = require('../cache/orgTopology');
const { rebuildFtsIndex } = require('../db/fts');
const { getDb } = require('../db/sqlite');
const config = require('../config');
const logger = require('../utils/logger');

async function bootstrap(slackClient) {
  const db = getDb();
  const orgCount = db.prepare('SELECT COUNT(*) AS c FROM orgs').get().c;

  if (orgCount === 0) {
    if (hasToken) {
      logger.info('No org data found — running full GitHub ingestion...');
      await ingestOrgTopology();
      await syncSlackMembers();
      await indexAllRepos(config.INGEST_CONCURRENCY);
      await buildExpertiseIndex();
      rebuildFtsIndex();
    } else {
      logger.info('No GitHub token — seeding demo org data...');
      seedDemoData();
    }
  } else {
    logger.info({ orgs: orgCount }, 'Org data found — loading from DB');
    await syncSlackMembers();
  }

  // Create team channels in Slack if we have a client (requires channels:manage scope)
  if (slackClient) {
    await createTeamChannels(slackClient).catch(err =>
      logger.warn({ err: err.message }, 'Team channel setup skipped — add channels:manage scope to enable')
    );
  }

  loadFromDb();
  logger.info('Knowledge base ready');
}

function startCronJobs() {
  // Sync Slack members every hour
  cron.schedule('7 * * * *', async () => {
    logger.info('Cron: syncing Slack members');
    await syncSlackMembers();
    loadFromDb();
  });

  if (hasToken) {
    // Refresh repo metadata every 4 hours
    cron.schedule('0 */4 * * *', async () => {
      logger.info('Cron: refreshing repo metadata');
      await ingestOrgTopology();
      loadFromDb();
    });

    // Rebuild expertise index daily at 2am
    cron.schedule('0 2 * * *', async () => {
      logger.info('Cron: rebuilding expertise index');
      await buildExpertiseIndex();
    });

    // Full re-ingestion every Sunday at 3am
    cron.schedule('0 3 * * 0', async () => {
      logger.info('Cron: full re-ingestion');
      await ingestOrgTopology();
      await indexAllRepos(config.INGEST_CONCURRENCY);
      await buildExpertiseIndex();
      rebuildFtsIndex();
      loadFromDb();
    });
  }

  logger.info('Cron jobs started');
}

module.exports = { bootstrap, startCronJobs };
