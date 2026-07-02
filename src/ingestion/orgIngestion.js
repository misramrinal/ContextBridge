// GitHub org topology ingestion — teams, members, repos
// Gracefully no-ops when GITHUB_TOKEN is not set
const { octokit, paginateAll, hasToken } = require('../github/client');
const { getDb } = require('../db/sqlite');
const { indexRepo } = require('../db/fts');
const config = require('../config');
const logger = require('../utils/logger');
const crypto = require('crypto');

function uuid() {
  return crypto.randomUUID();
}

async function ingestOrgTopology() {
  if (!hasToken) {
    logger.warn('GitHub token not set — skipping org topology ingestion');
    return { teams: 0, members: 0, repos: 0 };
  }

  const db = getDb();
  const org = config.GITHUB_ORG;
  const now = Date.now();

  // Ensure org row exists
  const orgId = org;
  db.prepare(`
    INSERT OR IGNORE INTO orgs (id, name, github_url, slack_team_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(orgId, org, `https://github.com/${org}`, config.SLACK_TEAM_ID, now, now);

  logger.info({ org }, 'Ingesting GitHub org topology...');

  // Fetch all teams
  const ghTeams = await paginateAll(octokit.teams.list, { org, per_page: 100 });
  logger.info({ count: ghTeams.length }, 'GitHub teams fetched');

  let memberCount = 0;
  let repoCount = 0;

  for (const ghTeam of ghTeams) {
    const teamId = `${org}/${ghTeam.slug}`;

    db.prepare(`
      INSERT INTO teams (id, org_id, name, slug, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(org_id, slug) DO UPDATE SET name=excluded.name, updated_at=excluded.updated_at
    `).run(teamId, orgId, ghTeam.name, ghTeam.slug, ghTeam.description || '', now, now);

    // Fetch team members
    const members = await paginateAll(octokit.teams.listMembersInOrg, { org, team_slug: ghTeam.slug, per_page: 100 });
    for (const m of members) {
      db.prepare(`
        INSERT OR IGNORE INTO members (id, github_login, display_name, team_id, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?)
      `).run(m.login, m.login, m.login, teamId, now, now);

      db.prepare(`
        INSERT OR IGNORE INTO team_members (team_id, member_id, joined_at) VALUES (?, ?, ?)
      `).run(teamId, m.login, now);
      memberCount++;
    }

    // Fetch team repos
    const repos = await paginateAll(octokit.teams.listReposInOrg, { org, team_slug: ghTeam.slug, per_page: 100 });
    for (const r of repos) {
      db.prepare(`
        INSERT INTO repos (id, org_id, team_id, name, full_name, github_url, default_branch, language, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(full_name) DO UPDATE SET team_id=excluded.team_id, updated_at=excluded.updated_at
      `).run(r.full_name, orgId, teamId, r.name, r.full_name, r.html_url, r.default_branch || 'main', r.language || '', r.description || '', now, now);
      indexRepo({ ...r, id: r.full_name, key_topics: '[]', api_surface: '[]' }, ghTeam.name);
      repoCount++;
    }
  }

  logger.info({ teams: ghTeams.length, members: memberCount, repos: repoCount }, 'Org topology ingestion complete');
  return { teams: ghTeams.length, members: memberCount, repos: repoCount };
}

module.exports = { ingestOrgTopology };
