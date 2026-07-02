// Syncs Slack workspace members into the members table
const { WebClient } = require('@slack/web-api');
const { getDb } = require('../db/sqlite');
const { indexMember } = require('../db/fts');
const config = require('../config');
const logger = require('../utils/logger');

const slack = new WebClient(config.SLACK_BOT_TOKEN);

async function syncSlackMembers() {
  logger.info('Syncing Slack members...');
  const db = getDb();
  const now = Date.now();
  let synced = 0;

  try {
    let cursor;
    do {
      const res = await slack.users.list({ team_id: config.SLACK_TEAM_ID, limit: 200, cursor });
      cursor = res.response_metadata?.next_cursor;

      for (const user of res.members) {
        if (user.deleted || user.is_bot || user.id === 'USLACKBOT') continue;

        const existing = db.prepare('SELECT id FROM members WHERE slack_user_id = ?').get(user.id);
        if (existing) {
          // Update Slack handle / display name if changed
          db.prepare(`
            UPDATE members SET slack_handle = ?, display_name = ?, updated_at = ?
            WHERE slack_user_id = ?
          `).run(
            `@${user.name}`,
            user.profile?.real_name || user.real_name || user.name,
            now,
            user.id
          );
        } else {
          // Insert new member — github_login defaults to slack username until GitHub sync
          const id = user.profile?.email?.split('@')[0] || user.name;
          db.prepare(`
            INSERT OR IGNORE INTO members
              (id, github_login, slack_user_id, slack_handle, display_name, email, avatar_url, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
          `).run(
            id,
            id,
            user.id,
            `@${user.name}`,
            user.profile?.real_name || user.real_name || user.name,
            user.profile?.email || null,
            user.profile?.image_72 || null,
            now,
            now
          );
          indexMember({ id, github_login: id, slack_handle: `@${user.name}`, display_name: user.profile?.real_name || user.name, role: '' });
        }
        synced++;
      }
    } while (cursor);

    logger.info({ synced }, 'Slack member sync complete');
    return synced;
  } catch (err) {
    logger.error({ err: err.message }, 'Slack member sync failed');
    return 0;
  }
}

module.exports = { syncSlackMembers };
