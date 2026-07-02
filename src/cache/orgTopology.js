const { getDb } = require('../db/sqlite');

// In-memory org topology maps — loaded from SQLite, refreshed on change
const orgTopology = {
  teams: new Map(),              // teamId → TeamObject
  members: new Map(),            // memberId → MemberObject
  repos: new Map(),              // repoFullName → RepoObject
  repoToTeam: new Map(),         // repoFullName → teamId
  slackChannelToTeam: new Map(), // channelId → teamId
  teamToSlackChannel: new Map(), // teamId → channelId
  membersBySlackId: new Map(),   // slackUserId → MemberObject
};

function loadFromDb() {
  const db = getDb();

  // Teams
  orgTopology.teams.clear();
  orgTopology.slackChannelToTeam.clear();
  orgTopology.teamToSlackChannel.clear();
  for (const row of db.prepare('SELECT * FROM teams').all()) {
    orgTopology.teams.set(row.id, row);
    if (row.slack_channel_id) {
      orgTopology.slackChannelToTeam.set(row.slack_channel_id, row.id);
      orgTopology.teamToSlackChannel.set(row.id, row.slack_channel_id);
    }
  }

  // Members
  orgTopology.members.clear();
  orgTopology.membersBySlackId.clear();
  for (const row of db.prepare('SELECT * FROM members').all()) {
    orgTopology.members.set(row.id, row);
    if (row.slack_user_id) {
      orgTopology.membersBySlackId.set(row.slack_user_id, row);
    }
  }

  // Repos
  orgTopology.repos.clear();
  orgTopology.repoToTeam.clear();
  for (const row of db.prepare('SELECT * FROM repos').all()) {
    orgTopology.repos.set(row.full_name, row);
    if (row.team_id) {
      orgTopology.repoToTeam.set(row.full_name, row.team_id);
    }
  }
}

function getTeamByChannel(channelId) {
  const teamId = orgTopology.slackChannelToTeam.get(channelId);
  return teamId ? orgTopology.teams.get(teamId) : null;
}

function getTeamByRepo(repoFullName) {
  const teamId = orgTopology.repoToTeam.get(repoFullName);
  return teamId ? orgTopology.teams.get(teamId) : null;
}

function getStats() {
  return {
    teams: orgTopology.teams.size,
    members: orgTopology.members.size,
    repos: orgTopology.repos.size,
  };
}

module.exports = { orgTopology, loadFromDb, getTeamByChannel, getTeamByRepo, getStats };
