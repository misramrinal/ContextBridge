const { Octokit } = require('@octokit/rest');
const { graphql } = require('@octokit/graphql');
const config = require('../config');
const logger = require('../utils/logger');

const hasToken = config.GITHUB_TOKEN && config.GITHUB_TOKEN.length > 0;

let octokit = null;
let gql = null;

if (hasToken) {
  octokit = new Octokit({
    auth: config.GITHUB_TOKEN,
    log: {
      warn: (msg) => logger.warn(msg),
      error: (msg) => logger.error(msg),
    },
  });
  gql = graphql.defaults({
    headers: { authorization: `token ${config.GITHUB_TOKEN}` },
  });
  logger.info('GitHub client initialized');
} else {
  logger.warn('GITHUB_TOKEN not set — GitHub ingestion disabled');
}

// Paginate all results from a GitHub REST endpoint
async function paginateAll(method, params = {}) {
  if (!octokit) return [];
  const results = [];
  for await (const response of octokit.paginate.iterator(method, params)) {
    results.push(...response.data);
  }
  return results;
}

module.exports = { octokit, gql, paginateAll, hasToken };
