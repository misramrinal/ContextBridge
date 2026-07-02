-- ContextBridge SQLite Schema
-- All CREATE TABLE statements use IF NOT EXISTS so this file is safe to run multiple times

-- =============================================
-- ORG TOPOLOGY
-- =============================================

CREATE TABLE IF NOT EXISTS orgs (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  github_url    TEXT NOT NULL,
  slack_team_id TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id                 TEXT PRIMARY KEY,
  org_id             TEXT NOT NULL REFERENCES orgs(id),
  name               TEXT NOT NULL,
  slug               TEXT NOT NULL,
  slack_channel_id   TEXT,
  slack_channel_name TEXT,
  lead_user_id       TEXT,
  description        TEXT,
  pagerduty_service_id TEXT,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL,
  UNIQUE(org_id, slug)
);

CREATE TABLE IF NOT EXISTS members (
  id                  TEXT PRIMARY KEY,
  github_login        TEXT NOT NULL UNIQUE,
  slack_user_id       TEXT,
  slack_handle        TEXT,
  display_name        TEXT NOT NULL,
  email               TEXT,
  avatar_url          TEXT,
  team_id             TEXT REFERENCES teams(id),
  role                TEXT,
  pagerduty_user_id   TEXT,
  status              TEXT NOT NULL DEFAULT 'active',
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id    TEXT NOT NULL REFERENCES teams(id),
  member_id  TEXT NOT NULL REFERENCES members(id),
  joined_at  INTEGER NOT NULL,
  PRIMARY KEY (team_id, member_id)
);

-- =============================================
-- REPOSITORIES
-- =============================================

CREATE TABLE IF NOT EXISTS repos (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES orgs(id),
  team_id          TEXT REFERENCES teams(id),
  name             TEXT NOT NULL,
  full_name        TEXT NOT NULL UNIQUE,
  github_url       TEXT NOT NULL,
  default_branch   TEXT NOT NULL DEFAULT 'main',
  language         TEXT,
  description      TEXT,
  ai_summary       TEXT,
  api_surface      TEXT,
  dependencies     TEXT,
  last_ingested_at INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS repo_api_endpoints (
  id          TEXT PRIMARY KEY,
  repo_id     TEXT NOT NULL REFERENCES repos(id),
  method      TEXT NOT NULL,
  path        TEXT NOT NULL,
  description TEXT,
  parameters  TEXT,
  response    TEXT,
  file_path   TEXT,
  line_number INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE(repo_id, method, path)
);

-- =============================================
-- DEPENDENCY GRAPH
-- =============================================

CREATE TABLE IF NOT EXISTS service_dependencies (
  id              TEXT PRIMARY KEY,
  caller_repo_id  TEXT NOT NULL REFERENCES repos(id),
  callee_repo_id  TEXT NOT NULL REFERENCES repos(id),
  endpoint_id     TEXT REFERENCES repo_api_endpoints(id),
  caller_file     TEXT,
  caller_line     INTEGER,
  dependency_type TEXT NOT NULL DEFAULT 'http_call',
  confidence      REAL NOT NULL DEFAULT 1.0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

-- =============================================
-- EXPERTISE INDEX
-- =============================================

CREATE TABLE IF NOT EXISTS expertise_scores (
  id               TEXT PRIMARY KEY,
  member_id        TEXT NOT NULL REFERENCES members(id),
  topic            TEXT NOT NULL,
  commit_score     REAL NOT NULL DEFAULT 0,
  review_score     REAL NOT NULL DEFAULT 0,
  slack_score      REAL NOT NULL DEFAULT 0,
  total_score      REAL NOT NULL DEFAULT 0,
  commit_count     INTEGER NOT NULL DEFAULT 0,
  review_count     INTEGER NOT NULL DEFAULT 0,
  evidence         TEXT,
  last_computed_at INTEGER NOT NULL,
  UNIQUE(member_id, topic)
);

-- =============================================
-- INGESTION & EVENTS
-- =============================================

CREATE TABLE IF NOT EXISTS ingestion_runs (
  id                TEXT PRIMARY KEY,
  target_type       TEXT NOT NULL,
  target_id         TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'running',
  started_at        INTEGER NOT NULL,
  finished_at       INTEGER,
  error             TEXT,
  records_processed INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id             TEXT PRIMARY KEY,
  event_type     TEXT NOT NULL,
  repo_full_name TEXT NOT NULL,
  payload        TEXT NOT NULL,
  processed      INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL
);

-- =============================================
-- INCIDENTS
-- =============================================

CREATE TABLE IF NOT EXISTS incidents (
  id               TEXT PRIMARY KEY,
  triggered_by     TEXT NOT NULL,
  service_name     TEXT NOT NULL,
  channel_id       TEXT NOT NULL,
  brief_message_ts TEXT,
  status           TEXT NOT NULL DEFAULT 'open',
  notified_teams   TEXT,
  created_at       INTEGER NOT NULL,
  resolved_at      INTEGER
);

-- =============================================
-- ALERTS
-- =============================================

CREATE TABLE IF NOT EXISTS breaking_change_alerts (
  id              TEXT PRIMARY KEY,
  source_repo_id  TEXT NOT NULL,
  pr_url          TEXT,
  endpoint_method TEXT NOT NULL,
  endpoint_path   TEXT NOT NULL,
  change_type     TEXT NOT NULL,
  change_summary  TEXT,
  affected_teams  TEXT,
  slack_message_ts TEXT,
  status          TEXT NOT NULL DEFAULT 'active',
  created_at      INTEGER NOT NULL
);

-- =============================================
-- FULL-TEXT SEARCH (FTS5)
-- Stores its own content for simplicity (no content= shadow table needed)
-- =============================================

CREATE VIRTUAL TABLE IF NOT EXISTS repos_fts USING fts5(
  repo_id,
  name,
  full_name,
  description,
  ai_summary,
  api_surface_text,
  key_topics,
  language,
  team_name,
  tokenize='porter unicode61'
);

CREATE VIRTUAL TABLE IF NOT EXISTS members_fts USING fts5(
  member_id,
  display_name,
  github_login,
  slack_handle,
  role,
  tokenize='porter unicode61'
);

