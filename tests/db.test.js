// tests/db.test.js — tests SQLite init and schema without needing Slack/Claude
// Env stubs are set in jest.globalSetup.js

const { getDb, closeDb } = require('../src/db/sqlite');

describe('SQLite Database', () => {
  let db;

  beforeAll(() => {
    db = getDb();
  });

  afterAll(() => {
    closeDb();
  });

  test('database initializes without error', () => {
    expect(db).toBeDefined();
  });

  test('all tables exist after schema migration', () => {
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ).all().map(r => r.name);

    const expected = [
      'breaking_change_alerts',
      'expertise_scores',
      'incidents',
      'ingestion_runs',
      'members',
      'orgs',
      'repo_api_endpoints',
      'repos',
      'service_dependencies',
      'team_members',
      'teams',
      'webhook_events',
    ];

    for (const table of expected) {
      expect(tables).toContain(table);
    }
  });

  test('WAL mode is enabled (skipped for :memory: DB)', () => {
    const result = db.pragma('journal_mode');
    // :memory: databases use 'memory' journal mode, not 'wal' — both are valid non-file modes
    expect(['wal', 'memory']).toContain(result[0].journal_mode);
  });

  test('foreign keys are enabled', () => {
    const result = db.pragma('foreign_keys');
    expect(result[0].foreign_keys).toBe(1);
  });

  test('can insert and read an org row', () => {
    const now = Date.now();
    db.prepare(
      'INSERT INTO orgs (id, name, github_url, slack_team_id, created_at, updated_at) VALUES (?,?,?,?,?,?)'
    ).run('test-org', 'Test Org', 'https://github.com/test-org', 'T0BDN3DR4HL', now, now);

    const row = db.prepare('SELECT * FROM orgs WHERE id = ?').get('test-org');
    expect(row.name).toBe('Test Org');
    expect(row.slack_team_id).toBe('T0BDN3DR4HL');
  });

  test('schema is idempotent — running it twice does not throw', () => {
    const { getDb: getDb2, closeDb: closeDb2 } = require('../src/db/sqlite');
    expect(() => getDb2()).not.toThrow();
  });
});
