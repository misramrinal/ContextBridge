// tests/orgTopology.test.js — tests the in-memory cache layer
// Env stubs are set in jest.globalSetup.js

const { getDb, closeDb } = require('../src/db/sqlite');
const { loadFromDb, getStats, getTeamByChannel, getTeamByRepo, orgTopology } = require('../src/cache/orgTopology');

describe('OrgTopology Cache', () => {
  let db;
  const now = Date.now();

  beforeAll(() => {
    db = getDb();

    // Seed test data
    db.prepare('INSERT INTO orgs (id, name, github_url, slack_team_id, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run('org-1', 'Acme Corp', 'https://github.com/acme', 'T0BDN3DR4HL', now, now);

    db.prepare('INSERT INTO teams (id, org_id, name, slug, slack_channel_id, slack_channel_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run('team-payments', 'org-1', 'Team Payments', 'team-payments', 'C0BD8MN03QX', '#team-payments', now, now);

    db.prepare('INSERT INTO members (id, github_login, slack_user_id, slack_handle, display_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
      .run('ravi-kumar', 'ravi-kumar', 'U0BDJ221NJF', '@ravi', 'Ravi Kumar', now, now);

    db.prepare('INSERT INTO repos (id, org_id, team_id, name, full_name, github_url, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run('acme/payments-service', 'org-1', 'team-payments', 'payments-service', 'acme/payments-service', 'https://github.com/acme/payments-service', now, now);

    loadFromDb();
  });

  afterAll(() => {
    closeDb();
  });

  test('loadFromDb populates team map', () => {
    expect(orgTopology.teams.size).toBe(1);
    expect(orgTopology.teams.get('team-payments').name).toBe('Team Payments');
  });

  test('loadFromDb populates member map', () => {
    expect(orgTopology.members.size).toBe(1);
    expect(orgTopology.members.get('ravi-kumar').display_name).toBe('Ravi Kumar');
  });

  test('loadFromDb populates repo map', () => {
    expect(orgTopology.repos.size).toBe(1);
    expect(orgTopology.repos.has('acme/payments-service')).toBe(true);
  });

  test('getStats returns correct counts', () => {
    const stats = getStats();
    expect(stats.teams).toBe(1);
    expect(stats.members).toBe(1);
    expect(stats.repos).toBe(1);
  });

  test('getTeamByChannel resolves channel to team', () => {
    const team = getTeamByChannel('C0BD8MN03QX');
    expect(team).not.toBeNull();
    expect(team.name).toBe('Team Payments');
  });

  test('getTeamByChannel returns null for unknown channel', () => {
    expect(getTeamByChannel('C999UNKNOWN')).toBeNull();
  });

  test('getTeamByRepo resolves repo to team', () => {
    const team = getTeamByRepo('acme/payments-service');
    expect(team).not.toBeNull();
    expect(team.slug).toBe('team-payments');
  });

  test('membersBySlackId resolves Slack user ID to member', () => {
    const member = orgTopology.membersBySlackId.get('U0BDJ221NJF');
    expect(member).toBeDefined();
    expect(member.display_name).toBe('Ravi Kumar');
  });
});
