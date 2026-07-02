const { App } = require('@slack/bolt');
const config = require('../config');

const app = new App({
  token: config.SLACK_BOT_TOKEN,
  appToken: config.SLACK_APP_TOKEN,
  signingSecret: config.SLACK_SIGNING_SECRET,
  socketMode: true,
  logLevel: 'warn',
});

module.exports = app;
