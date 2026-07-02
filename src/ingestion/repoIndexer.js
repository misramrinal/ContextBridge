// Repo indexer — fetches key files per repo and uses Claude to generate ai_summary + api_surface
// Gracefully no-ops when GitHub token is not set
const { octokit, hasToken } = require('../github/client');
const { completeJSON, SMART_MODEL } = require('../ai/client');
const { getDb } = require('../db/sqlite');
const { indexRepo } = require('../db/fts');
const logger = require('../utils/logger');

const REPO_ANALYSIS_SYSTEM = `You are an expert software architect analyzing a GitHub repository.
Extract structured information from the provided files.
Return ONLY a valid JSON object with exactly this shape — no prose, no markdown:
{
  "summary": "2-3 sentence plain English description of what this service does",
  "domain": "one of: payments | identity | platform | data | mobile | infra | frontend | ml | other",
  "api_endpoints": [
    {
      "method": "GET|POST|PUT|DELETE|PATCH",
      "path": "/api/v1/...",
      "description": "what this endpoint does"
    }
  ],
  "external_dependencies": ["service-name-1"],
  "key_topics": ["kafka", "postgres", "auth"],
  "tech_stack": ["express", "postgres"]
}`;

// Fetch a single file from GitHub, returns empty string on 404
async function fetchFile(owner, repo, path, branch = 'main') {
  try {
    const res = await octokit.repos.getContent({ owner, repo, path, ref: branch });
    if (res.data.encoding === 'base64') {
      return Buffer.from(res.data.content, 'base64').toString('utf8');
    }
    return '';
  } catch {
    return '';
  }
}

// Heuristic: find route/handler files from the repo tree
async function findRouteFiles(owner, repo, branch = 'main') {
  try {
    const tree = await octokit.git.getTree({ owner, repo, tree_sha: branch, recursive: '1' });
    const routePatterns = /\/(routes?|controllers?|handlers?|api)\//i;
    const filePatterns = /\.(js|ts|py|go|java|rb)$/i;
    return tree.data.tree
      .filter(f => f.type === 'blob' && routePatterns.test(f.path) && filePatterns.test(f.path))
      .slice(0, 8) // cap at 8 files to stay within token limits
      .map(f => f.path);
  } catch {
    return [];
  }
}

async function indexSingleRepo(repoFullName) {
  if (!hasToken) return;

  const db = getDb();
  const [owner, repoName] = repoFullName.split('/');

  const repoRow = db.prepare('SELECT * FROM repos WHERE full_name = ?').get(repoFullName);
  if (!repoRow) return;

  logger.info({ repo: repoFullName }, 'Indexing repo...');
  const branch = repoRow.default_branch || 'main';

  // 1. Fetch README
  const readme = await fetchFile(owner, repoName, 'README.md', branch) ||
                 await fetchFile(owner, repoName, 'readme.md', branch);

  // 2. Fetch package.json / go.mod for dependency info
  const pkgJson = await fetchFile(owner, repoName, 'package.json', branch);
  const goMod = await fetchFile(owner, repoName, 'go.mod', branch);
  const depInfo = pkgJson || goMod || '';

  // 3. Find and fetch route files
  const routePaths = await findRouteFiles(owner, repoName, branch);
  const routeContents = await Promise.all(routePaths.map(p => fetchFile(owner, repoName, p, branch)));
  const routeText = routePaths.map((p, i) => `// File: ${p}\n${routeContents[i]}`).join('\n\n');

  // 4. Build prompt — cap total content at ~40k chars
  const content = [readme, depInfo, routeText].join('\n\n').slice(0, 40000);

  if (!content.trim()) {
    logger.warn({ repo: repoFullName }, 'No content found for repo, skipping AI analysis');
    return;
  }

  // 5. Send to Claude
  let analysis;
  try {
    analysis = await completeJSON(
      `Repository: ${repoFullName}\n\n${content}`,
      { model: SMART_MODEL, system: REPO_ANALYSIS_SYSTEM }
    );
  } catch (err) {
    logger.warn({ repo: repoFullName, err: err.message }, 'Claude analysis failed');
    return;
  }

  // 6. Persist
  const now = Date.now();
  db.prepare(`
    UPDATE repos SET
      ai_summary = ?,
      api_surface = ?,
      dependencies = ?,
      last_ingested_at = ?,
      updated_at = ?
    WHERE full_name = ?
  `).run(
    analysis.summary || '',
    JSON.stringify(analysis.api_endpoints || []),
    JSON.stringify(analysis.tech_stack || []),
    now,
    now,
    repoFullName
  );

  // 7. Upsert API endpoints
  const endpointStmt = db.prepare(`
    INSERT INTO repo_api_endpoints (id, repo_id, method, path, description, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(repo_id, method, path) DO UPDATE SET description=excluded.description, updated_at=excluded.updated_at
  `);
  for (const ep of (analysis.api_endpoints || [])) {
    const id = `${repoFullName}:${ep.method}:${ep.path}`;
    endpointStmt.run(id, repoRow.id, ep.method, ep.path, ep.description || '', now, now);
  }

  // 8. Update FTS index
  const updatedRepo = db.prepare(`
    SELECT r.*, t.name AS team_name FROM repos r LEFT JOIN teams t ON t.id = r.team_id WHERE r.full_name = ?
  `).get(repoFullName);
  if (updatedRepo) {
    indexRepo(
      { ...updatedRepo, key_topics: JSON.stringify(analysis.key_topics || []) },
      updatedRepo.team_name || ''
    );
  }

  logger.info({ repo: repoFullName, endpoints: (analysis.api_endpoints || []).length }, 'Repo indexed');
}

// Batch index all repos that have not been ingested yet
async function indexAllRepos(concurrency = 5) {
  if (!hasToken) return;

  const pLimit = (await import('p-limit')).default;
  const limit = pLimit(concurrency);

  const db = getDb();
  const repos = db.prepare("SELECT full_name FROM repos WHERE last_ingested_at IS NULL").all();
  logger.info({ count: repos.length }, 'Starting batch repo indexing');

  await Promise.all(repos.map(r => limit(() => indexSingleRepo(r.full_name))));
  logger.info('Batch repo indexing complete');
}

module.exports = { indexSingleRepo, indexAllRepos };
