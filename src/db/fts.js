// FTS5 search helpers — full-text search over repos and members
const { getDb } = require('./sqlite');
const logger = require('../utils/logger');

function indexRepo(repo, teamName = '') {
  const db = getDb();

  const apiSurfaceText = (() => {
    try {
      const endpoints = JSON.parse(repo.api_surface || '[]');
      return endpoints.map(e => `${e.method} ${e.path} ${e.description || ''}`).join(' ');
    } catch { return ''; }
  })();

  const keyTopics = (() => {
    try {
      const t = JSON.parse(repo.key_topics || '[]');
      return Array.isArray(t) ? t.join(' ') : '';
    } catch { return ''; }
  })();

  const repoId = repo.id || repo.full_name;

  // Delete existing entry then re-insert
  db.prepare("DELETE FROM repos_fts WHERE repo_id = ?").run(repoId);
  db.prepare(`
    INSERT INTO repos_fts(repo_id, name, full_name, description, ai_summary, api_surface_text, key_topics, language, team_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    repoId,
    repo.name || '',
    repo.full_name || '',
    repo.description || '',
    repo.ai_summary || '',
    apiSurfaceText,
    keyTopics,
    repo.language || '',
    teamName || repo.team_name || ''
  );
}

function indexMember(member) {
  const db = getDb();
  const memberId = member.id || member.github_login;
  db.prepare("DELETE FROM members_fts WHERE member_id = ?").run(memberId);
  db.prepare(`
    INSERT INTO members_fts(member_id, display_name, github_login, slack_handle, role)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    memberId,
    member.display_name || '',
    member.github_login || '',
    member.slack_handle || '',
    member.role || ''
  );
}

// Sanitise query for FTS5 — strip special chars that would cause parse errors
function sanitiseFtsQuery(query) {
  // Replace hyphens, colons, slashes, quotes, and other FTS5 operators with spaces
  return query.replace(/[-:/'"*()]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Search repos — returns full repo rows with team info joined
function searchRepos(query, limit = 5) {
  const db = getDb();
  const safeQuery = sanitiseFtsQuery(query);
  try {
    const ftsRows = db.prepare(`
      SELECT repo_id, bm25(repos_fts) AS score
      FROM repos_fts
      WHERE repos_fts MATCH ?
      ORDER BY score
      LIMIT ?
    `).all(safeQuery, limit);

    if (ftsRows.length === 0) return [];

    const ids = ftsRows.map(r => r.repo_id);
    const placeholders = ids.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT r.*, t.name AS team_name, t.slack_channel_id, t.slug AS team_slug
      FROM repos r
      LEFT JOIN teams t ON t.id = r.team_id
      WHERE r.id IN (${placeholders})
    `).all(...ids);

    // Re-sort by FTS score order
    const scoreMap = new Map(ftsRows.map(r => [r.repo_id, r.score]));
    return rows.sort((a, b) => (scoreMap.get(a.id) || 0) - (scoreMap.get(b.id) || 0));
  } catch (err) {
    logger.warn({ err: err.message, query }, 'FTS search failed, falling back to LIKE');
    return db.prepare(`
      SELECT r.*, t.name AS team_name, t.slack_channel_id, t.slug AS team_slug
      FROM repos r
      LEFT JOIN teams t ON t.id = r.team_id
      WHERE r.name LIKE ? OR r.description LIKE ? OR r.ai_summary LIKE ?
      LIMIT ?
    `).all(`%${query}%`, `%${query}%`, `%${query}%`, limit);
  }
}

// Search members — returns full member rows with team info joined
function searchMembers(query, limit = 5) {
  const db = getDb();
  const safeQuery = sanitiseFtsQuery(query);
  try {
    const ftsRows = db.prepare(`
      SELECT member_id, bm25(members_fts) AS score
      FROM members_fts
      WHERE members_fts MATCH ?
      ORDER BY score
      LIMIT ?
    `).all(safeQuery, limit);

    if (ftsRows.length === 0) return [];

    const ids = ftsRows.map(r => r.member_id);
    const placeholders = ids.map(() => '?').join(',');
    return db.prepare(`
      SELECT m.*, t.name AS team_name, t.slack_channel_id
      FROM members m
      LEFT JOIN teams t ON t.id = m.team_id
      WHERE m.id IN (${placeholders})
    `).all(...ids);
  } catch (err) {
    logger.warn({ err: err.message, query }, 'Members FTS failed, falling back to LIKE');
    return db.prepare(`
      SELECT m.*, t.name AS team_name, t.slack_channel_id
      FROM members m
      LEFT JOIN teams t ON t.id = m.team_id
      WHERE m.display_name LIKE ? OR m.github_login LIKE ?
      LIMIT ?
    `).all(`%${query}%`, `%${query}%`, limit);
  }
}

// Rebuild entire FTS index from DB (called after bulk ingestion)
function rebuildFtsIndex() {
  const db = getDb();
  db.prepare("DELETE FROM repos_fts").run();
  db.prepare("DELETE FROM members_fts").run();

  const repos = db.prepare(`
    SELECT r.*, t.name AS team_name FROM repos r LEFT JOIN teams t ON t.id = r.team_id
  `).all();
  for (const repo of repos) indexRepo(repo, repo.team_name || '');

  const members = db.prepare("SELECT * FROM members").all();
  for (const member of members) indexMember(member);

  logger.info({ repos: repos.length, members: members.length }, 'FTS index rebuilt');
}

module.exports = { indexRepo, indexMember, searchRepos, searchMembers, rebuildFtsIndex };
