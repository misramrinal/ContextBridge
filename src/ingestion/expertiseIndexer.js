// Expertise indexer — builds per-author topic scores from GitHub commit history
// Gracefully no-ops when GitHub token is not set
const { octokit, hasToken } = require('../github/client');
const { getDb } = require('../db/sqlite');
const logger = require('../utils/logger');
const crypto = require('crypto');

// Keyword-to-topic mapping (fast, no Claude call needed for this)
const TOPIC_KEYWORDS = {
  kafka: ['kafka', 'consumer', 'producer', 'topic', 'broker', 'partition'],
  postgres: ['postgres', 'postgresql', 'psql', 'pg ', 'database', 'sql', 'migration'],
  redis: ['redis', 'cache', 'ttl', 'pub/sub', 'pubsub'],
  auth: ['auth', 'oauth', 'jwt', 'token', 'login', 'session', 'password', 'saml', 'sso'],
  payments: ['payment', 'stripe', 'charge', 'refund', 'billing', 'invoice'],
  kubernetes: ['kubernetes', 'k8s', 'helm', 'docker', 'container', 'pod', 'deployment'],
  react: ['react', 'component', 'jsx', 'hooks', 'redux', 'frontend', 'ui'],
  graphql: ['graphql', 'query', 'mutation', 'resolver', 'schema'],
  api: ['api', 'rest', 'endpoint', 'route', 'handler', 'controller', 'swagger', 'openapi'],
  ml: ['model', 'training', 'inference', 'tensorflow', 'pytorch', 'embedding', 'vector'],
};

function extractTopics(text) {
  const lower = text.toLowerCase();
  return Object.entries(TOPIC_KEYWORDS)
    .filter(([, keywords]) => keywords.some(kw => lower.includes(kw)))
    .map(([topic]) => topic);
}

async function buildExpertiseIndex() {
  if (!hasToken) {
    logger.warn('GitHub token not set — skipping expertise index');
    return;
  }

  const db = getDb();
  const repos = db.prepare("SELECT full_name FROM repos").all();
  logger.info({ repos: repos.length }, 'Building expertise index...');

  // accumulate: authorLogin -> topic -> count
  const scores = new Map();

  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString(); // 90 days

  for (const { full_name } of repos) {
    const [owner, repo] = full_name.split('/');
    try {
      const commits = await octokit.paginate(octokit.repos.listCommits, {
        owner, repo, since, per_page: 100,
      });

      for (const commit of commits) {
        const author = commit.author?.login || commit.commit?.author?.name;
        if (!author) continue;

        const message = commit.commit?.message || '';
        const topics = extractTopics(message);

        if (!scores.has(author)) scores.set(author, new Map());
        const authorMap = scores.get(author);
        for (const topic of topics) {
          authorMap.set(topic, (authorMap.get(topic) || 0) + 1);
        }
      }
    } catch (err) {
      logger.warn({ repo: full_name, err: err.message }, 'Could not fetch commits');
    }
  }

  // Persist scores
  const now = Date.now();
  const upsert = db.prepare(`
    INSERT INTO expertise_scores (id, member_id, topic, commit_score, total_score, commit_count, last_computed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(member_id, topic) DO UPDATE SET
      commit_score = excluded.commit_score,
      total_score  = excluded.total_score,
      commit_count = excluded.commit_count,
      last_computed_at = excluded.last_computed_at
  `);

  let saved = 0;
  for (const [author, topicMap] of scores) {
    for (const [topic, count] of topicMap) {
      const score = Math.min(count / 10, 1.0); // normalise 0-1
      upsert.run(`${author}:${topic}`, author, topic, score, score, count, now);
      saved++;
    }
  }

  logger.info({ saved }, 'Expertise index built');
}

module.exports = { buildExpertiseIndex };
