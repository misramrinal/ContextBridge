// GitHub webhook receiver — validates HMAC signature, dispatches to feature handlers
const express = require('express');
const crypto = require('crypto');
const config = require('../config');
const logger = require('../utils/logger');
const { getDb } = require('../db/sqlite');

function verifySignature(req) {
  const sig = req.headers['x-hub-signature-256'];
  if (!sig || !config.GITHUB_WEBHOOK_SECRET) return false;
  const computed = 'sha256=' + crypto
    .createHmac('sha256', config.GITHUB_WEBHOOK_SECRET)
    .update(req.body)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(computed));
  } catch {
    return false; // length mismatch etc.
  }
}

function isDuplicateDelivery(deliveryId) {
  if (!deliveryId) return false;
  const db = getDb();
  const existing = db.prepare('SELECT id FROM webhook_events WHERE id = ?').get(deliveryId);
  return !!existing;
}

function recordDelivery(deliveryId, eventType, repoFullName, payload) {
  const db = getDb();
  db.prepare(`
    INSERT OR IGNORE INTO webhook_events (id, event_type, repo_full_name, payload, processed, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `).run(deliveryId || crypto.randomUUID(), eventType, repoFullName || '', JSON.stringify(payload).slice(0, 100000), Date.now());
}

function createWebhookServer(slackClient) {
  const { handleMergedPR } = require('../features/breakingChangeDetector');

  const app = express();

  // Real GitHub webhook endpoint — requires raw body for HMAC verification
  app.post('/webhooks/github', express.raw({ type: 'application/json' }), (req, res) => {
    if (!verifySignature(req)) {
      logger.warn('Webhook signature verification failed');
      return res.status(401).send('Invalid signature');
    }

    res.status(200).send('ok'); // ack immediately, process async

    const deliveryId = req.headers['x-github-delivery'];
    const eventType = req.headers['x-github-event'];
    let payload;
    try {
      payload = JSON.parse(req.body);
    } catch {
      logger.warn('Could not parse webhook payload');
      return;
    }

    if (isDuplicateDelivery(deliveryId)) {
      logger.info({ deliveryId }, 'Duplicate webhook delivery, skipping');
      return;
    }
    recordDelivery(deliveryId, eventType, payload.repository?.full_name, payload);

    if (eventType === 'pull_request' && payload.action === 'closed' && payload.pull_request?.merged) {
      handleMergedPR(payload, slackClient).catch(err =>
        logger.error({ err: err.message }, 'handleMergedPR failed')
      );
    }
  });

  // Test/demo endpoint — simulates a merged PR without needing a real GitHub webhook or public URL.
  // Body: { repoFullName, prUrl, diffSummary, endpointMethod, endpointPath, changeType, changeSummary }
  app.post('/test/breaking-change', express.json(), (req, res) => {
    const body = req.body || {};
    if (!body.repoFullName) {
      return res.status(400).json({ error: 'repoFullName is required' });
    }

    res.status(202).json({ status: 'processing' });

    const simulatedPayload = {
      __simulated: true,
      repository: { full_name: body.repoFullName },
      pull_request: {
        html_url: body.prUrl || `https://github.com/${body.repoFullName}/pull/999`,
        merged: true,
        base: { sha: 'base-sha' },
        merge_commit_sha: 'head-sha',
      },
      __simulatedChange: {
        method: body.endpointMethod || 'POST',
        path: body.endpointPath || '/api/v1/refund',
        change_type: body.changeType || 'modified',
        breaking: body.breaking !== false,
        summary: body.changeSummary || 'Response schema changed',
      },
    };

    handleMergedPR(simulatedPayload, slackClient).catch(err =>
      logger.error({ err: err.message }, 'Simulated breaking change failed')
    );
  });

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  return app;
}

module.exports = { createWebhookServer };
