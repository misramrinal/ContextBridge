// Comprehensive demo org data covering all 6 ContextBridge features
// Feature coverage:
//   Feature 1 (Breaking Change Alerts)  → service_dependencies + api_endpoints
//   Feature 2 (Incident Command)        → service_dependencies + team ownership + on-call
//   Feature 3 (Change Impact Analyzer)  → service_dependencies + api_endpoints + callers
//   Feature 4 (Expertise Finder)        → expertise_scores (multi-topic, multi-member)
//   Feature 5 (RFC Routing)             → teams + members with diverse domains
//   Feature 6 (Kickoff Assistant)       → repos with rich ai_summary + team contacts

const { getDb } = require('../db/sqlite');
const { rebuildFtsIndex } = require('../db/fts');
const logger = require('../utils/logger');

// ─── ORG ─────────────────────────────────────────────────────────────────────

const DEMO_ORG = {
  id: 'demo-org',
  name: 'Acme Engineering',
  github_url: 'https://github.com/acme-corp',
};

// ─── TEAMS ───────────────────────────────────────────────────────────────────

const DEMO_TEAMS = [
  {
    id: 'demo-org/team-payments',
    name: 'Team Payments', slug: 'team-payments',
    slack_channel_id: 'C0BD8MN03QX', slack_channel_name: '#team-payments',
    description: 'Owns all payment processing, billing, refunds, and Stripe integration.',
    pagerduty_service_id: 'PD-PAYMENTS-001',
  },
  {
    id: 'demo-org/team-identity',
    name: 'Team Identity', slug: 'team-identity',
    slack_channel_id: 'C0BDLPUJZ7X', slack_channel_name: '#team-identity',
    description: 'Owns user authentication, OAuth2, JWT tokens, and session management.',
    pagerduty_service_id: 'PD-IDENTITY-001',
  },
  {
    id: 'demo-org/team-platform',
    name: 'Team Platform', slug: 'team-platform',
    slack_channel_id: 'C0BD8MN03QX', slack_channel_name: '#team-platform',
    description: 'Owns shared infrastructure: Kafka event bus, shared libraries, CI/CD, and developer tooling.',
    pagerduty_service_id: 'PD-PLATFORM-001',
  },
  {
    id: 'demo-org/team-data',
    name: 'Team Data', slug: 'team-data',
    slack_channel_id: 'C0BDLPUJZ7X', slack_channel_name: '#team-data',
    description: 'Owns the analytics pipeline, data warehouse, ML infrastructure, and reporting.',
    pagerduty_service_id: 'PD-DATA-001',
  },
  {
    id: 'demo-org/team-mobile',
    name: 'Team Mobile', slug: 'team-mobile',
    slack_channel_id: 'C0BD8MN03QX', slack_channel_name: '#team-mobile',
    description: 'Owns iOS and Android apps, the mobile BFF GraphQL gateway, and push notifications.',
    pagerduty_service_id: 'PD-MOBILE-001',
  },
  {
    id: 'demo-org/team-security',
    name: 'Team Security', slug: 'team-security',
    slack_channel_id: 'C0BDLPUJZ7X', slack_channel_name: '#team-security',
    description: 'Owns security reviews, pen testing, compliance, and secret management.',
    pagerduty_service_id: null,
  },
];

// ─── MEMBERS ─────────────────────────────────────────────────────────────────
// Real Slack user IDs from T0BDN3DR4HL (TestSandbox1):
//   U0BDLQ2FNJZ = Binayak Mohanta  → Platform lead (Ravi Kumar)
//   U0BDHRC5DTM = Demo User         → Identity lead (Priya Sharma)
//   U0BDN3DTJ3G = SDK User          → Payments lead (Mike Chen)
//   U0BE1CQD38X = Mrinal2           → Data lead (Carlos Mendez)
//   U0BEJMYU457 = Maximus           → Mobile lead (Jen Lee)

const DEMO_MEMBERS = [
  // Team Platform
  { id: 'ravi-kumar',   github_login: 'ravi-kumar',   slack_user_id: 'U0BDLQ2FNJZ', slack_handle: '@binayak', display_name: 'Ravi Kumar',    team_id: 'demo-org/team-platform', role: 'lead' },
  { id: 'sarah-park',   github_login: 'sarah-park',   slack_user_id: null,          slack_handle: '@sarah',   display_name: 'Sarah Park',    team_id: 'demo-org/team-platform', role: 'senior' },
  // Team Identity
  { id: 'priya-sharma', github_login: 'priya-sharma', slack_user_id: 'U0BDHRC5DTM', slack_handle: '@demo',    display_name: 'Priya Sharma',  team_id: 'demo-org/team-identity', role: 'lead' },
  { id: 'omar-faruk',   github_login: 'omar-faruk',   slack_user_id: null,          slack_handle: '@omar',    display_name: 'Omar Faruk',    team_id: 'demo-org/team-identity', role: 'engineer' },
  // Team Payments
  { id: 'mike-chen',    github_login: 'mike-chen',    slack_user_id: 'U0BDN3DTJ3G', slack_handle: '@sdkuser', display_name: 'Mike Chen',     team_id: 'demo-org/team-payments', role: 'lead' },
  { id: 'ananya-iyer',  github_login: 'ananya-iyer',  slack_user_id: null,          slack_handle: '@ananya',  display_name: 'Ananya Iyer',   team_id: 'demo-org/team-payments', role: 'senior' },
  // Team Data
  { id: 'carlos-m',     github_login: 'carlos-m',     slack_user_id: 'U0BE1CQD38X', slack_handle: '@mrinal2', display_name: 'Carlos Mendez', team_id: 'demo-org/team-data',     role: 'lead' },
  { id: 'nina-ross',    github_login: 'nina-ross',    slack_user_id: null,          slack_handle: '@nina',    display_name: 'Nina Ross',     team_id: 'demo-org/team-data',     role: 'engineer' },
  // Team Mobile
  { id: 'jen-lee',      github_login: 'jen-lee',      slack_user_id: 'U0BEJMYU457', slack_handle: '@maximus', display_name: 'Jen Lee',       team_id: 'demo-org/team-mobile',   role: 'lead' },
  { id: 'arjun-nair',   github_login: 'arjun-nair',   slack_user_id: null,          slack_handle: '@arjun',   display_name: 'Arjun Nair',    team_id: 'demo-org/team-mobile',   role: 'engineer' },
  // Team Security
  { id: 'leila-h',      github_login: 'leila-h',      slack_user_id: null,          slack_handle: '@leila',   display_name: 'Leila Hassan',  team_id: 'demo-org/team-security', role: 'lead' },
];

// ─── REPOS ───────────────────────────────────────────────────────────────────

const DEMO_REPOS = [
  // ── Team Payments ──────────────────────────────────────────────────────────
  {
    id: 'demo-org/payments-service',
    org_id: 'demo-org', team_id: 'demo-org/team-payments',
    name: 'payments-service', full_name: 'demo-org/payments-service',
    github_url: 'https://github.com/acme-corp/payments-service',
    language: 'Node.js', default_branch: 'main',
    description: 'Core payment processing and billing service',
    ai_summary: 'Handles all payment processing, Stripe integration, refunds, and invoice generation. Exposes REST APIs consumed by order-service, mobile-bff, and notification-service. Critical path — all checkout flows pass through this service.',
    api_surface: JSON.stringify([
      { method: 'POST', path: '/api/v1/charge',         description: 'Create a new charge against a payment method' },
      { method: 'POST', path: '/api/v1/refund',         description: 'Issue a full or partial refund for a charge' },
      { method: 'GET',  path: '/api/v1/invoice/:id',    description: 'Fetch invoice details by ID' },
      { method: 'GET',  path: '/api/v1/payment-methods',description: 'List saved payment methods for a user' },
      { method: 'POST', path: '/api/v1/subscription',   description: 'Create or update a subscription plan' },
    ]),
    key_topics: JSON.stringify(['payments', 'stripe', 'billing', 'refund', 'subscription']),
  },
  {
    id: 'demo-org/order-service',
    org_id: 'demo-org', team_id: 'demo-org/team-payments',
    name: 'order-service', full_name: 'demo-org/order-service',
    github_url: 'https://github.com/acme-corp/order-service',
    language: 'Node.js', default_branch: 'main',
    description: 'Order lifecycle management — create, track, fulfil, cancel',
    ai_summary: 'Manages the full order lifecycle from cart checkout to delivery. Calls payments-service to charge customers, auth-service to validate sessions, and notification-service to send confirmation emails. Publishes OrderCreated and OrderFulfilled events to the event bus.',
    api_surface: JSON.stringify([
      { method: 'POST', path: '/api/v1/orders',          description: 'Create a new order from cart' },
      { method: 'GET',  path: '/api/v1/orders/:id',      description: 'Fetch order details and status' },
      { method: 'PUT',  path: '/api/v1/orders/:id',      description: 'Update order status' },
      { method: 'POST', path: '/api/v1/orders/:id/cancel', description: 'Cancel an order and trigger refund' },
    ]),
    key_topics: JSON.stringify(['orders', 'payments', 'fulfillment', 'api']),
  },

  // ── Team Identity ──────────────────────────────────────────────────────────
  {
    id: 'demo-org/auth-service',
    org_id: 'demo-org', team_id: 'demo-org/team-identity',
    name: 'auth-service', full_name: 'demo-org/auth-service',
    github_url: 'https://github.com/acme-corp/auth-service',
    language: 'Go', default_branch: 'main',
    description: 'User authentication, JWT token issuance, and session management',
    ai_summary: 'Central authentication service. Handles user login via email/password and OAuth2 (Google, GitHub). Issues and validates JWT tokens. Every other service in the org calls this to validate tokens — it is the most critical shared dependency. Downtime here causes org-wide auth failures.',
    api_surface: JSON.stringify([
      { method: 'POST', path: '/api/v1/login',          description: 'Authenticate user with credentials, return JWT' },
      { method: 'POST', path: '/api/v1/refresh',        description: 'Refresh an expired access token using refresh token' },
      { method: 'GET',  path: '/api/v1/user/profile',   description: 'Get the authenticated user profile object' },
      { method: 'POST', path: '/api/v1/logout',         description: 'Invalidate access and refresh tokens' },
      { method: 'POST', path: '/api/v1/verify',         description: 'Verify a JWT token and return claims' },
    ]),
    key_topics: JSON.stringify(['auth', 'jwt', 'oauth', 'identity', 'session', 'security']),
  },
  {
    id: 'demo-org/user-profile-service',
    org_id: 'demo-org', team_id: 'demo-org/team-identity',
    name: 'user-profile-service', full_name: 'demo-org/user-profile-service',
    github_url: 'https://github.com/acme-corp/user-profile-service',
    language: 'Go', default_branch: 'main',
    description: 'User profile CRUD, preferences, and avatar management',
    ai_summary: 'Stores and serves user profile data including name, avatar, preferences, and account settings. Consumed by mobile-bff, notification-service, and analytics-pipeline for user enrichment. Contains PII — all changes require security review.',
    api_surface: JSON.stringify([
      { method: 'GET',   path: '/api/v1/users/:id',          description: 'Get user profile by ID' },
      { method: 'PUT',   path: '/api/v1/users/:id',          description: 'Update user profile fields' },
      { method: 'GET',   path: '/api/v1/users/:id/preferences', description: 'Get user notification and app preferences' },
      { method: 'PUT',   path: '/api/v1/users/:id/preferences', description: 'Update user preferences' },
      { method: 'DELETE',path: '/api/v1/users/:id',          description: 'Delete user account and all PII (GDPR)' },
    ]),
    key_topics: JSON.stringify(['user', 'profile', 'identity', 'pii', 'gdpr', 'preferences']),
  },

  // ── Team Platform ──────────────────────────────────────────────────────────
  {
    id: 'demo-org/event-bus',
    org_id: 'demo-org', team_id: 'demo-org/team-platform',
    name: 'event-bus', full_name: 'demo-org/event-bus',
    github_url: 'https://github.com/acme-corp/event-bus',
    language: 'Java', default_branch: 'main',
    description: 'Kafka-based internal event bus — shared async messaging backbone',
    ai_summary: 'Provides Kafka consumer and producer client libraries used by all services for async event-driven communication. Manages consumer group offsets, dead-letter queues, and schema registry. Includes a Kafka consumer group lag monitoring dashboard. All services depend on this for async workflows.',
    api_surface: JSON.stringify([]),
    key_topics: JSON.stringify(['kafka', 'event', 'async', 'platform', 'consumer', 'producer', 'schema-registry']),
  },
  {
    id: 'demo-org/notification-service',
    org_id: 'demo-org', team_id: 'demo-org/team-platform',
    name: 'notification-service', full_name: 'demo-org/notification-service',
    github_url: 'https://github.com/acme-corp/notification-service',
    language: 'Node.js', default_branch: 'main',
    description: 'Multi-channel notification delivery — email, SMS, and push',
    ai_summary: 'Dispatches notifications via email (SendGrid), SMS (Twilio), and mobile push (FCM/APNs). Consumes NotificationRequested events from the Kafka event bus. Calls user-profile-service to fetch user contact details and preferences. Called directly by order-service for transactional emails.',
    api_surface: JSON.stringify([
      { method: 'POST', path: '/api/v1/notify',          description: 'Send a notification to one or more users' },
      { method: 'GET',  path: '/api/v1/notifications/:id', description: 'Get delivery status of a notification' },
    ]),
    key_topics: JSON.stringify(['notifications', 'email', 'sms', 'push', 'sendgrid', 'twilio', 'platform']),
  },
  {
    id: 'demo-org/shared-libs',
    org_id: 'demo-org', team_id: 'demo-org/team-platform',
    name: 'shared-libs', full_name: 'demo-org/shared-libs',
    github_url: 'https://github.com/acme-corp/shared-libs',
    language: 'TypeScript', default_branch: 'main',
    description: 'Shared utility libraries: logging, tracing, error handling, config',
    ai_summary: 'Monorepo of internal npm packages shared across all Node.js and TypeScript services. Includes standardised logging (pino), distributed tracing (OpenTelemetry), error handling middleware, and feature flag client. Breaking changes here affect every service.',
    api_surface: JSON.stringify([]),
    key_topics: JSON.stringify(['shared', 'platform', 'logging', 'tracing', 'typescript', 'npm']),
  },

  // ── Team Data ──────────────────────────────────────────────────────────────
  {
    id: 'demo-org/analytics-pipeline',
    org_id: 'demo-org', team_id: 'demo-org/team-data',
    name: 'analytics-pipeline', full_name: 'demo-org/analytics-pipeline',
    github_url: 'https://github.com/acme-corp/analytics-pipeline',
    language: 'Python', default_branch: 'main',
    description: 'Real-time analytics ingestion, enrichment, and data warehouse loading',
    ai_summary: 'Consumes domain events from Kafka (orders, payments, user actions), enriches them by calling user-profile-service and auth-service, and loads into Snowflake for reporting. Runs daily Spark jobs for aggregated metrics. Feeds the ML feature store for recommendation models.',
    api_surface: JSON.stringify([]),
    key_topics: JSON.stringify(['kafka', 'analytics', 'data', 'postgres', 'snowflake', 'spark', 'ml', 'python']),
  },

  // ── Team Mobile ────────────────────────────────────────────────────────────
  {
    id: 'demo-org/mobile-bff',
    org_id: 'demo-org', team_id: 'demo-org/team-mobile',
    name: 'mobile-bff', full_name: 'demo-org/mobile-bff',
    github_url: 'https://github.com/acme-corp/mobile-bff',
    language: 'TypeScript', default_branch: 'main',
    description: 'Backend-for-frontend GraphQL gateway for iOS and Android apps',
    ai_summary: 'GraphQL API gateway aggregating data from auth-service, user-profile-service, payments-service, and order-service into optimised mobile payloads. Handles device registration for push notifications and token refresh. Only client-facing service — all mobile traffic enters here.',
    api_surface: JSON.stringify([
      { method: 'POST', path: '/graphql',               description: 'Primary GraphQL endpoint for mobile clients' },
      { method: 'POST', path: '/api/v1/device/register', description: 'Register device token for push notifications' },
      { method: 'GET',  path: '/api/v1/health',         description: 'Health check' },
    ]),
    key_topics: JSON.stringify(['graphql', 'mobile', 'bff', 'ios', 'android', 'typescript', 'gateway']),
  },
];

// ─── SERVICE DEPENDENCIES ────────────────────────────────────────────────────
// caller_repo_id → callee_repo_id (who calls whom)
// This powers Features 1, 2, 3 (breaking changes, incident blast radius, impact analysis)

const DEMO_DEPENDENCIES = [
  // order-service calls payments-service
  { id: 'dep-001', caller_repo_id: 'demo-org/order-service',       callee_repo_id: 'demo-org/payments-service',      endpoint_id: 'demo-org/payments-service:POST:/api/v1/charge', caller_file: 'src/services/paymentsClient.js', caller_line: 47,  dependency_type: 'http_call', confidence: 1.0 },
  { id: 'dep-002', caller_repo_id: 'demo-org/order-service',       callee_repo_id: 'demo-org/payments-service',      endpoint_id: 'demo-org/payments-service:POST:/api/v1/refund', caller_file: 'src/services/paymentsClient.js', caller_line: 89,  dependency_type: 'http_call', confidence: 1.0 },
  // order-service calls auth-service
  { id: 'dep-003', caller_repo_id: 'demo-org/order-service',       callee_repo_id: 'demo-org/auth-service',          endpoint_id: 'demo-org/auth-service:POST:/api/v1/verify',     caller_file: 'src/middleware/auth.js',         caller_line: 23,  dependency_type: 'http_call', confidence: 1.0 },
  // order-service calls notification-service
  { id: 'dep-004', caller_repo_id: 'demo-org/order-service',       callee_repo_id: 'demo-org/notification-service',  endpoint_id: 'demo-org/notification-service:POST:/api/v1/notify', caller_file: 'src/events/orderCreated.js', caller_line: 61, dependency_type: 'http_call', confidence: 1.0 },

  // mobile-bff calls auth-service
  { id: 'dep-005', caller_repo_id: 'demo-org/mobile-bff',          callee_repo_id: 'demo-org/auth-service',          endpoint_id: 'demo-org/auth-service:POST:/api/v1/verify',     caller_file: 'src/middleware/authMiddleware.ts', caller_line: 31, dependency_type: 'http_call', confidence: 1.0 },
  { id: 'dep-006', caller_repo_id: 'demo-org/mobile-bff',          callee_repo_id: 'demo-org/auth-service',          endpoint_id: 'demo-org/auth-service:POST:/api/v1/refresh',    caller_file: 'src/resolvers/auth.ts',          caller_line: 55, dependency_type: 'http_call', confidence: 1.0 },
  // mobile-bff calls user-profile-service
  { id: 'dep-007', caller_repo_id: 'demo-org/mobile-bff',          callee_repo_id: 'demo-org/user-profile-service',  endpoint_id: 'demo-org/user-profile-service:GET:/api/v1/users/:id', caller_file: 'src/resolvers/user.ts',    caller_line: 78, dependency_type: 'http_call', confidence: 1.0 },
  // mobile-bff calls payments-service
  { id: 'dep-008', caller_repo_id: 'demo-org/mobile-bff',          callee_repo_id: 'demo-org/payments-service',      endpoint_id: 'demo-org/payments-service:GET:/api/v1/payment-methods', caller_file: 'src/resolvers/payments.ts', caller_line: 112, dependency_type: 'http_call', confidence: 1.0 },
  // mobile-bff calls order-service
  { id: 'dep-009', caller_repo_id: 'demo-org/mobile-bff',          callee_repo_id: 'demo-org/order-service',         endpoint_id: 'demo-org/order-service:GET:/api/v1/orders/:id', caller_file: 'src/resolvers/orders.ts',      caller_line: 94, dependency_type: 'http_call', confidence: 1.0 },

  // notification-service calls user-profile-service
  { id: 'dep-010', caller_repo_id: 'demo-org/notification-service', callee_repo_id: 'demo-org/user-profile-service', endpoint_id: 'demo-org/user-profile-service:GET:/api/v1/users/:id', caller_file: 'src/enrichment/userEnricher.js', caller_line: 34, dependency_type: 'http_call', confidence: 1.0 },

  // analytics-pipeline calls auth-service
  { id: 'dep-011', caller_repo_id: 'demo-org/analytics-pipeline',  callee_repo_id: 'demo-org/auth-service',          endpoint_id: 'demo-org/auth-service:GET:/api/v1/user/profile', caller_file: 'pipelines/user_enrichment.py', caller_line: 201, dependency_type: 'http_call', confidence: 0.9 },
  // analytics-pipeline calls user-profile-service
  { id: 'dep-012', caller_repo_id: 'demo-org/analytics-pipeline',  callee_repo_id: 'demo-org/user-profile-service',  endpoint_id: 'demo-org/user-profile-service:GET:/api/v1/users/:id', caller_file: 'pipelines/user_enrichment.py', caller_line: 218, dependency_type: 'http_call', confidence: 0.9 },

  // All services use event-bus (SDK import)
  { id: 'dep-013', caller_repo_id: 'demo-org/order-service',        callee_repo_id: 'demo-org/event-bus', caller_file: 'src/events/publisher.js',        caller_line: 12, dependency_type: 'sdk_import', confidence: 1.0 },
  { id: 'dep-014', caller_repo_id: 'demo-org/payments-service',     callee_repo_id: 'demo-org/event-bus', caller_file: 'src/events/publisher.js',        caller_line: 9,  dependency_type: 'sdk_import', confidence: 1.0 },
  { id: 'dep-015', caller_repo_id: 'demo-org/notification-service', callee_repo_id: 'demo-org/event-bus', caller_file: 'src/consumers/eventConsumer.js', caller_line: 5,  dependency_type: 'sdk_import', confidence: 1.0 },
  { id: 'dep-016', caller_repo_id: 'demo-org/analytics-pipeline',   callee_repo_id: 'demo-org/event-bus', caller_file: 'consumers/event_consumer.py',   caller_line: 8,  dependency_type: 'sdk_import', confidence: 1.0 },

  // All Node.js/TS services use shared-libs
  { id: 'dep-017', caller_repo_id: 'demo-org/order-service',        callee_repo_id: 'demo-org/shared-libs', caller_file: 'package.json', caller_line: 1, dependency_type: 'sdk_import', confidence: 1.0 },
  { id: 'dep-018', caller_repo_id: 'demo-org/payments-service',     callee_repo_id: 'demo-org/shared-libs', caller_file: 'package.json', caller_line: 1, dependency_type: 'sdk_import', confidence: 1.0 },
  { id: 'dep-019', caller_repo_id: 'demo-org/mobile-bff',           callee_repo_id: 'demo-org/shared-libs', caller_file: 'package.json', caller_line: 1, dependency_type: 'sdk_import', confidence: 1.0 },
  { id: 'dep-020', caller_repo_id: 'demo-org/notification-service', callee_repo_id: 'demo-org/shared-libs', caller_file: 'package.json', caller_line: 1, dependency_type: 'sdk_import', confidence: 1.0 },
];

// ─── EXPERTISE SCORES ────────────────────────────────────────────────────────
// Covers many topics so Expertise Finder returns useful ranked results

const DEMO_EXPERTISE = [
  // Ravi Kumar — Kafka & platform expert
  { id: 'ravi:kafka',      member_id: 'ravi-kumar',   topic: 'kafka',      commit_count: 47, review_count: 12, total_score: 0.95 },
  { id: 'ravi:platform',   member_id: 'ravi-kumar',   topic: 'platform',   commit_count: 82, review_count: 24, total_score: 0.98 },
  { id: 'ravi:kubernetes', member_id: 'ravi-kumar',   topic: 'kubernetes', commit_count: 31, review_count: 8,  total_score: 0.80 },
  { id: 'ravi:tracing',    member_id: 'ravi-kumar',   topic: 'tracing',    commit_count: 22, review_count: 5,  total_score: 0.72 },
  // Sarah Park — platform & typescript
  { id: 'sarah:typescript',member_id: 'sarah-park',   topic: 'typescript', commit_count: 43, review_count: 11, total_score: 0.85 },
  { id: 'sarah:platform',  member_id: 'sarah-park',   topic: 'platform',   commit_count: 43, review_count: 9,  total_score: 0.80 },
  { id: 'sarah:kafka',     member_id: 'sarah-park',   topic: 'kafka',      commit_count: 12, review_count: 3,  total_score: 0.45 },
  // Priya Sharma — auth, security & Go
  { id: 'priya:auth',      member_id: 'priya-sharma', topic: 'auth',       commit_count: 63, review_count: 19, total_score: 0.97 },
  { id: 'priya:jwt',       member_id: 'priya-sharma', topic: 'jwt',        commit_count: 55, review_count: 16, total_score: 0.94 },
  { id: 'priya:oauth',     member_id: 'priya-sharma', topic: 'oauth',      commit_count: 40, review_count: 14, total_score: 0.88 },
  { id: 'priya:security',  member_id: 'priya-sharma', topic: 'security',   commit_count: 38, review_count: 20, total_score: 0.90 },
  { id: 'priya:kafka',     member_id: 'priya-sharma', topic: 'kafka',      commit_count: 31, review_count: 6,  total_score: 0.75 },
  { id: 'priya:golang',    member_id: 'priya-sharma', topic: 'golang',     commit_count: 58, review_count: 12, total_score: 0.92 },
  // Omar Faruk — identity & user data
  { id: 'omar:user',       member_id: 'omar-faruk',   topic: 'user',       commit_count: 35, review_count: 8,  total_score: 0.78 },
  { id: 'omar:auth',       member_id: 'omar-faruk',   topic: 'auth',       commit_count: 21, review_count: 7,  total_score: 0.65 },
  // Mike Chen — payments & billing
  { id: 'mike:payments',   member_id: 'mike-chen',    topic: 'payments',   commit_count: 71, review_count: 22, total_score: 0.95 },
  { id: 'mike:stripe',     member_id: 'mike-chen',    topic: 'stripe',     commit_count: 64, review_count: 18, total_score: 0.93 },
  { id: 'mike:billing',    member_id: 'mike-chen',    topic: 'billing',    commit_count: 52, review_count: 14, total_score: 0.88 },
  // Ananya Iyer — payments & api
  { id: 'ananya:payments', member_id: 'ananya-iyer',  topic: 'payments',   commit_count: 38, review_count: 10, total_score: 0.78 },
  { id: 'ananya:api',      member_id: 'ananya-iyer',  topic: 'api',        commit_count: 45, review_count: 12, total_score: 0.82 },
  // Carlos Mendez — data, kafka, ML
  { id: 'carlos:analytics',member_id: 'carlos-m',     topic: 'analytics',  commit_count: 55, review_count: 8,  total_score: 0.90 },
  { id: 'carlos:kafka',    member_id: 'carlos-m',     topic: 'kafka',      commit_count: 18, review_count: 4,  total_score: 0.60 },
  { id: 'carlos:ml',       member_id: 'carlos-m',     topic: 'ml',         commit_count: 42, review_count: 9,  total_score: 0.85 },
  { id: 'carlos:python',   member_id: 'carlos-m',     topic: 'python',     commit_count: 67, review_count: 15, total_score: 0.92 },
  { id: 'carlos:spark',    member_id: 'carlos-m',     topic: 'spark',      commit_count: 28, review_count: 6,  total_score: 0.74 },
  // Nina Ross — data & postgres
  { id: 'nina:postgres',   member_id: 'nina-ross',    topic: 'postgres',   commit_count: 39, review_count: 11, total_score: 0.82 },
  { id: 'nina:analytics',  member_id: 'nina-ross',    topic: 'analytics',  commit_count: 27, review_count: 5,  total_score: 0.70 },
  // Jen Lee — mobile, GraphQL
  { id: 'jen:mobile',      member_id: 'jen-lee',      topic: 'mobile',     commit_count: 88, review_count: 27, total_score: 0.98 },
  { id: 'jen:graphql',     member_id: 'jen-lee',      topic: 'graphql',    commit_count: 61, review_count: 18, total_score: 0.93 },
  { id: 'jen:ios',         member_id: 'jen-lee',      topic: 'ios',        commit_count: 44, review_count: 11, total_score: 0.84 },
  // Arjun Nair — mobile & react
  { id: 'arjun:mobile',    member_id: 'arjun-nair',   topic: 'mobile',     commit_count: 32, review_count: 7,  total_score: 0.72 },
  { id: 'arjun:react',     member_id: 'arjun-nair',   topic: 'react',      commit_count: 51, review_count: 13, total_score: 0.86 },
  // Leila Hassan — security
  { id: 'leila:security',  member_id: 'leila-h',      topic: 'security',   commit_count: 48, review_count: 31, total_score: 0.96 },
  { id: 'leila:auth',      member_id: 'leila-h',      topic: 'auth',       commit_count: 22, review_count: 18, total_score: 0.78 },
];

// ─── SEED FUNCTION ────────────────────────────────────────────────────────────

function seedDemoData() {
  const db = getDb();
  const now = Date.now();

  const existingOrg = db.prepare('SELECT id FROM orgs WHERE id = ?').get(DEMO_ORG.id);
  if (existingOrg) {
    logger.info('Demo data already seeded — skipping');
    return;
  }

  logger.info('Seeding demo org data...');

  // Org
  db.prepare('INSERT OR IGNORE INTO orgs (id, name, github_url, slack_team_id, created_at, updated_at) VALUES (?,?,?,?,?,?)')
    .run(DEMO_ORG.id, DEMO_ORG.name, DEMO_ORG.github_url, 'T0BDN3DR4HL', now, now);

  // Teams
  for (const t of DEMO_TEAMS) {
    db.prepare(`
      INSERT OR IGNORE INTO teams
        (id, org_id, name, slug, slack_channel_id, slack_channel_name, description, pagerduty_service_id, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).run(t.id, DEMO_ORG.id, t.name, t.slug, t.slack_channel_id, t.slack_channel_name, t.description, t.pagerduty_service_id || null, now, now);
  }

  // Members
  for (const m of DEMO_MEMBERS) {
    db.prepare(`
      INSERT OR IGNORE INTO members
        (id, github_login, slack_user_id, slack_handle, display_name, team_id, role, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,'active',?,?)
    `).run(m.id, m.github_login, m.slack_user_id || null, m.slack_handle, m.display_name, m.team_id, m.role, now, now);
    db.prepare('INSERT OR IGNORE INTO team_members (team_id, member_id, joined_at) VALUES (?,?,?)')
      .run(m.team_id, m.id, now);
  }

  // Set team leads
  const leadMap = {
    'demo-org/team-platform':  'ravi-kumar',
    'demo-org/team-identity':  'priya-sharma',
    'demo-org/team-payments':  'mike-chen',
    'demo-org/team-data':      'carlos-m',
    'demo-org/team-mobile':    'jen-lee',
    'demo-org/team-security':  'leila-h',
  };
  for (const [teamId, leadId] of Object.entries(leadMap)) {
    db.prepare('UPDATE teams SET lead_user_id = ? WHERE id = ?').run(leadId, teamId);
  }

  // Repos + API endpoints
  for (const r of DEMO_REPOS) {
    db.prepare(`
      INSERT OR IGNORE INTO repos
        (id, org_id, team_id, name, full_name, github_url, default_branch, language, description, ai_summary, api_surface, last_ingested_at, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(r.id, r.org_id, r.team_id, r.name, r.full_name, r.github_url, r.default_branch || 'main',
           r.language, r.description, r.ai_summary, r.api_surface, now, now, now);

    for (const ep of JSON.parse(r.api_surface)) {
      const epId = `${r.id}:${ep.method}:${ep.path}`;
      db.prepare(`
        INSERT OR IGNORE INTO repo_api_endpoints (id, repo_id, method, path, description, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?)
      `).run(epId, r.id, ep.method, ep.path, ep.description, now, now);
    }
  }

  // Service dependencies (the dependency graph)
  for (const d of DEMO_DEPENDENCIES) {
    db.prepare(`
      INSERT OR IGNORE INTO service_dependencies
        (id, caller_repo_id, callee_repo_id, endpoint_id, caller_file, caller_line, dependency_type, confidence, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).run(d.id, d.caller_repo_id, d.callee_repo_id, d.endpoint_id || null,
           d.caller_file || null, d.caller_line || null, d.dependency_type, d.confidence, now, now);
  }

  // Expertise scores
  for (const e of DEMO_EXPERTISE) {
    db.prepare(`
      INSERT OR IGNORE INTO expertise_scores
        (id, member_id, topic, commit_score, review_score, total_score, commit_count, review_count, last_computed_at)
      VALUES (?,?,?,?,?,?,?,?,?)
    `).run(e.id, e.member_id, e.topic, e.total_score, e.total_score * 0.6,
           e.total_score, e.commit_count, e.review_count || 0, now);
  }

  // Rebuild FTS index
  rebuildFtsIndex();

  logger.info({
    teams:       DEMO_TEAMS.length,
    members:     DEMO_MEMBERS.length,
    repos:       DEMO_REPOS.length,
    dependencies:DEMO_DEPENDENCIES.length,
    expertise:   DEMO_EXPERTISE.length,
  }, 'Demo data seeded successfully');
}

// Creates team channels in Slack and updates the DB with their real channel IDs.
// Requires channels:manage scope on the bot token.
// Safe to call multiple times — skips channels whose name already exists in Slack.
async function createTeamChannels(slackClient) {
  const db = getDb();
  const now = Date.now();

  const teamSlugs = [
    'team-payments', 'team-identity', 'team-platform',
    'team-data', 'team-mobile', 'team-security',
  ];

  let created = 0;
  let skipped = 0;

  // Fetch all existing channels once so we can check by name
  let existingChannels = [];
  try {
    const list = await slackClient.conversations.list({ types: 'public_channel', limit: 200 });
    existingChannels = list.channels || [];
  } catch (err) {
    logger.warn({ err: err.message }, 'Could not list channels — will attempt creation anyway');
  }

  for (const slug of teamSlugs) {
    const team = db.prepare('SELECT id, slack_channel_id, slack_channel_name FROM teams WHERE slug = ?').get(slug);
    if (!team) continue;

    // Check if a channel with this exact slug name already exists in Slack
    const existing = existingChannels.find(c => c.name === slug);
    if (existing) {
      // Already exists — make sure our DB has the right ID
      if (team.slack_channel_id !== existing.id) {
        db.prepare('UPDATE teams SET slack_channel_id = ?, slack_channel_name = ?, updated_at = ? WHERE slug = ?')
          .run(existing.id, `#${slug}`, now, slug);
        logger.info({ slug, channelId: existing.id }, 'Linked existing team channel');
      }
      skipped++;
      continue;
    }

    // Create it fresh
    try {
      const res = await slackClient.conversations.create({ name: slug, is_private: false });
      const channelId = res.channel.id;

      db.prepare('UPDATE teams SET slack_channel_id = ?, slack_channel_name = ?, updated_at = ? WHERE slug = ?')
        .run(channelId, `#${slug}`, now, slug);

      // Set topic to team description
      const teamRow = db.prepare('SELECT name, description FROM teams WHERE slug = ?').get(slug);
      if (teamRow?.description) {
        await slackClient.conversations.setTopic({ channel: channelId, topic: teamRow.description });
      }

      // Post welcome message
      const teamDisplayName = slug.replace('team-', '').replace(/\b\w/g, c => c.toUpperCase());
      await slackClient.chat.postMessage({
        channel: channelId,
        text: `:wave: *Team ${teamDisplayName}* channel is live!\n${teamRow?.description || ''}\n\nMention <@${process.env.BOT_USER_ID || 'contextbridge'}> any time for instant org knowledge.`,
      });

      logger.info({ slug, channelId }, 'Team channel created');
      created++;
    } catch (err) {
      logger.warn({ slug, err: err.message }, 'Could not create team channel');
    }
  }

  // Reload topology so new channel IDs are in memory
  const { loadFromDb } = require('../cache/orgTopology');
  loadFromDb();

  logger.info({ created, skipped }, 'Team channel setup complete');
  return { created, skipped };
}

module.exports = { seedDemoData, createTeamChannels, DEMO_TEAMS, DEMO_REPOS, DEMO_MEMBERS };
