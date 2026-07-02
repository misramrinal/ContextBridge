const pino = require('pino');
const config = require('../config');

const logger = pino({
  level: config.LOG_LEVEL || 'info',
  transport: config.NODE_ENV === 'development'
    ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } }
    : undefined,
});

module.exports = logger;
