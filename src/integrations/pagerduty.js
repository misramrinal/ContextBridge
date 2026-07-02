// PagerDuty integration — resolves current on-call for a team/service.
// Gracefully returns null when PAGERDUTY_API_KEY is not configured (falls back to team lead).
const axios = require('axios');
const config = require('../config');
const logger = require('../utils/logger');

const BASE_URL = 'https://api.pagerduty.com';
const hasKey = !!config.PAGERDUTY_API_KEY;

async function getCurrentOnCall(serviceId) {
  if (!hasKey || !serviceId) return null;

  try {
    const service = await get(`/services/${serviceId}`, { include: ['escalation_policies'] });
    const policyId = service.service?.escalation_policy?.id;
    if (!policyId) return null;

    const oncalls = await get('/oncalls', {
      'escalation_policy_ids[]': policyId,
      include: ['users'],
    });

    const current = oncalls.oncalls?.[0];
    if (!current) return null;

    return {
      name: current.user.summary,
      email: current.user.email,
      viaPagerDuty: true,
    };
  } catch (err) {
    logger.warn({ err: err.message, serviceId }, 'PagerDuty lookup failed');
    return null;
  }
}

async function get(path, params = {}) {
  const response = await axios.get(`${BASE_URL}${path}`, {
    headers: {
      Authorization: `Token token=${config.PAGERDUTY_API_KEY}`,
      Accept: 'application/vnd.pagerduty+json;version=2',
    },
    params,
  });
  return response.data;
}

module.exports = { getCurrentOnCall, hasKey };
