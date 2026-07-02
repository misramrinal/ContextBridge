# ContextBridge — Phase-Wise Implementation Plan

> Derived from [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)  
> 7-day hackathon build schedule · Slack Agents for Organizations Track · Slack Hackathon 2026

---

## Overview

The build is split into **5 phases** across 7 days. Each phase has a hard deliverable — a runnable checkpoint — so you can demo partial progress at any point and know exactly what is and isn't working.

```
Day 1 ──── Phase 1: Foundation          (scaffold + Slack bot alive)
Day 2 ──── Phase 2: Knowledge Ingestion (GitHub → SQLite + Qdrant indexed)
Day 3-4 ── Phase 3: Core Features       (Breaking Change Alerts + Incident Command)
Day 5 ──── Phase 4: Query Features      (Change Impact + Expertise Finder)
Day 6-7 ── Phase 5: Advanced Features   (RFC Routing + Kickoff Assistant + polish)
```

---

## Phase 1 — Foundation & Infrastructure
**Duration:** Day 1 (~ 6-8 hours)  
**Deliverable:** Bot is alive in Slack, responds to @mentions with "thinking...", project scaffold is wired end-to-end.

---

### 1.1 Project Scaffold

**Goal:** Create the directory structure, install all dependencies, and have Node.js start without errors.

```
contextbridge/
├── src/
│   ├── index.js                  ← entry point
│   ├── slack/
│   │   ├── app.js                ← Bolt app init
│   │   └── handlers/
│   │       └── mention.js        ← app_mention handler
│   ├── db/
│   │   ├── sqlite.js             ← better-sqlite3 init + migrations
│   │   └── schema.sql            ← full DDL from §4.1 of IMPLEMENTATION_PLAN.md
│   ├── cache/
│   │   └── orgTopology.js        ← in-memory cache from §4.2
│   ├── config/
│   │   └── index.js              ← dotenv + zod validation of all env vars
│   └── utils/
│       └── logger.js             ← pino logger
├── .env                          ← secrets (never committed)
├── .env.example                  ← template with all required keys
├── package.json
└── docker-compose.yml            ← Qdrant sidecar
```

**Steps:**

1. `npm init -y` — initialize package
2. Install all dependencies:
   ```bash
   npm install @slack/bolt @anthropic-ai/sdk @octokit/rest @octokit/graphql \
     @qdrant/js-client-rest better-sqlite3 axios dotenv node-cron \
     pino zod node-cache parse-diff simple-git express \
     @google/googleapis @notionhq/client
   npm install --save-dev jest supertest nodemon
   ```
3. Create `.env` with all required variables (see §12.1 of IMPLEMENTATION_PLAN.md):
   ```
   SLACK_BOT_TOKEN=xoxb-...
   SLACK_APP_TOKEN=xapp-...          # Socket Mode app-level token
   SLACK_SIGNING_SECRET=...
   SLACK_TEAM_ID=T0BDN3DR4HL
   ANTHROPIC_API_KEY=sk-ant-...
   GITHUB_TOKEN=ghp_...
   GITHUB_ORG=your-org-name
   GITHUB_WEBHOOK_SECRET=...
   QDRANT_URL=http://localhost:6333
   PAGERDUTY_API_KEY=...             # optional for hackathon
   NOTION_API_KEY=...                # optional for hackathon
   GOOGLE_SERVICE_ACCOUNT_KEY_PATH=  # optional for hackathon
   ```
4. Create `docker-compose.yml` and start Qdrant:
   ```yaml
   services:
     qdrant:
       image: qdrant/qdrant
       ports: ["6333:6333"]
       volumes: ["./qdrant_data:/qdrant/storage"]
   ```
   ```bash
   docker-compose up -d
   ```
5. Write `src/config/index.js` — validate all env vars with Zod on startup. Fail fast if any required var is missing.
6. Write `src/utils/logger.js` — pino with `level: 'info'` in prod, `'debug'` in dev.

---

### 1.2 SQLite Database

**Goal:** All tables created on first run from a single schema file.

**Steps:**

1. Write `src/db/schema.sql` — paste the complete DDL from §4.1 of IMPLEMENTATION_PLAN.md (orgs, teams, members, team_members, repos, repo_api_endpoints, service_dependencies, expertise_scores, ingestion_runs, webhook_events, incidents tables).
2. Write `src/db/sqlite.js`:
   ```javascript
   const Database = require('better-sqlite3');
   const fs = require('fs');
   const path = require('path');

   let db;

   function getDb() {
     if (!db) {
       db = new Database(process.env.DB_PATH || './contextbridge.db');
       db.pragma('journal_mode = WAL');       // better concurrent read performance
       db.pragma('foreign_keys = ON');
       const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
       db.exec(schema);                       // idempotent: CREATE TABLE IF NOT EXISTS
     }
     return db;
   }

   module.exports = { getDb };
   ```

**Checkpoint:** `node -e "require('./src/db/sqlite.js').getDb()"` runs without error and creates `contextbridge.db`.

---

### 1.3 Slack Bot (Socket Mode)

**Goal:** Bot connects to Slack, responds to every @mention with "Thinking..." in a thread, then follows up with the actual response.

**Steps:**

1. Create a Slack App at api.slack.com/apps with these settings:
   - Enable **Socket Mode** (App Settings → Socket Mode)
   - Generate an **App-Level Token** with `connections:write` scope → this is `SLACK_APP_TOKEN`
   - Subscribe to Bot Events: `app_mention`, `message.channels`, `message.groups`
   - Add Bot Token Scopes: `app_mentions:read`, `channels:history`, `channels:read`, `chat:write`, `groups:history`, `groups:read`, `im:history`, `im:write`, `mpim:history`, `mpim:write`, `users:read`, `users:read.email`
   - Install app to workspace → copy Bot User OAuth Token → `SLACK_BOT_TOKEN`

2. Write `src/slack/app.js`:
   ```javascript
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
   ```

3. Write `src/slack/handlers/mention.js` — the core handler pattern all features use:
   ```javascript
   const app = require('../app');

   app.event('app_mention', async ({ event, client, say }) => {
     // 1. Immediately post "thinking" to preserve thread context
     const thinkingMsg = await client.chat.postMessage({
       channel: event.channel,
       thread_ts: event.thread_ts || event.ts,
       text: '_Thinking..._',
     });

     try {
       // 2. Route to feature dispatcher (wired in Phase 3+)
       const response = await dispatch(event);

       // 3. Update the thinking message with the real response
       await client.chat.update({
         channel: event.channel,
         ts: thinkingMsg.ts,
         text: response.text || '',
         blocks: response.blocks || undefined,
       });
     } catch (err) {
       await client.chat.update({
         channel: event.channel,
         ts: thinkingMsg.ts,
         text: `Sorry, something went wrong: ${err.message}`,
       });
     }
   });

   // Placeholder dispatcher (replaced in Phase 3)
   async function dispatch(event) {
     return { text: `You said: ${event.text}` };
   }
   ```

4. Write `src/index.js`:
   ```javascript
   const app = require('./slack/app');
   const { getDb } = require('./db/sqlite');
   const logger = require('./utils/logger');

   require('./slack/handlers/mention');  // register all event handlers

   (async () => {
     getDb();  // init DB on startup
     await app.start();
     logger.info('ContextBridge is running');
   })();
   ```

**Checkpoint:** `node src/index.js` → bot appears online in Slack → typing `@contextbridge hello` in any channel → bot replies "You said: @contextbridge hello" in thread.

---

### 1.4 Intent Classifier (Claude)

**Goal:** Every @mention is classified into one of 7 intents before being routed. This is the brain of the dispatcher.

**Steps:**

1. Create `src/ai/intentClassifier.js`:
   ```javascript
   const Anthropic = require('@anthropic-ai/sdk');
   const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

   const INTENTS = [
     'BREAKING_CHANGE_ALERT',   // proactive — triggered by webhook, not @mention
     'INCIDENT_COMMAND',        // "incident: auth service 503"
     'CHANGE_IMPACT',           // "analyze impact of changing X"
     'EXPERTISE_FINDER',        // "who knows kafka"
     'RFC_ROUTING',             // "review this RFC [url]"
     'KICKOFF_ASSISTANT',       // "i'm building a new notification system"
     'ORG_LOOKUP',              // "who owns order-service" / "what does payments-service do"
     'UNKNOWN',
   ];

   async function classifyIntent(text) {
     const response = await client.messages.create({
       model: 'claude-haiku-4-5-20251001',   // fast model — under 300ms
       max_tokens: 200,
       system: `You are an intent classifier for ContextBridge, an AI org-knowledge agent.
   Classify the user message into exactly one intent from this list:
   ${INTENTS.join(', ')}

   Rules:
   - INCIDENT_COMMAND: message contains "incident" keyword or describes a production outage
   - CHANGE_IMPACT: message asks about impact/blast radius/who uses before a change
   - EXPERTISE_FINDER: message asks who knows / who is best at / who can help with a topic
   - RFC_ROUTING: message contains a doc URL or asks who should review something
   - KICKOFF_ASSISTANT: describes a new project and asks who to coordinate with
   - ORG_LOOKUP: simple owner/team/repo lookup question
   - UNKNOWN: anything else

   Respond with JSON only: {"intent": "INTENT_NAME", "confidence": 0.0-1.0, "extracted": "key phrase"}`,
       messages: [{ role: 'user', content: text }],
     });

     try {
       return JSON.parse(response.content[0].text);
     } catch {
       return { intent: 'UNKNOWN', confidence: 0, extracted: text };
     }
   }

   module.exports = { classifyIntent, INTENTS };
   ```

2. Update the `dispatch()` function in `mention.js` to call `classifyIntent` and log the result. Route to a stub handler for each intent (returns "Feature not yet implemented").

**Checkpoint:** `@contextbridge incident: auth 503` → bot replies intent: INCIDENT_COMMAND. `@contextbridge who knows kafka` → EXPERTISE_FINDER.

---

### Phase 1 Exit Criteria

| Check | Status |
|---|---|
| `docker-compose up` starts Qdrant at localhost:6333 | ✓ |
| `node src/index.js` starts without error | ✓ |
| Bot responds to @mention in Slack within 3 seconds | ✓ |
| Intent classifier correctly routes 5 test messages | ✓ |
| SQLite DB created with all tables | ✓ |

---

## Phase 2 — Knowledge Ingestion Pipeline
**Duration:** Day 2 (~ 8 hours)  
**Deliverable:** All org repos, teams, and members are indexed in SQLite + Qdrant. The bot can answer basic "who owns X" questions from the knowledge base.

---

### 2.1 Qdrant Collections Setup

**Goal:** Create the 4 vector collections on startup if they don't exist.

**Steps:**

1. Create `src/db/qdrant.js`:
   ```javascript
   const { QdrantClient } = require('@qdrant/js-client-rest');
   const client = new QdrantClient({ url: process.env.QDRANT_URL });

   const COLLECTIONS = {
     REPO_SUMMARIES: 'repo_summaries',
     CODE_CHUNKS: 'code_chunks',
     COMMIT_MESSAGES: 'commit_messages',
     SLACK_MESSAGES: 'slack_messages',
   };

   const VECTOR_SIZE = 1024;  // Voyage AI voyage-code-2 output dimension

   async function initCollections() {
     const existing = (await client.getCollections()).collections.map(c => c.name);
     for (const name of Object.values(COLLECTIONS)) {
       if (!existing.includes(name)) {
         await client.createCollection(name, {
           vectors: { size: VECTOR_SIZE, distance: 'Cosine' },
         });
         // Create payload indexes for filtering
         await client.createPayloadIndex(name, { field_name: 'team_id', field_schema: 'keyword' });
         await client.createPayloadIndex(name, { field_name: 'repo_id', field_schema: 'keyword' });
       }
     }
   }

   async function upsert(collectionName, points) {
     await client.upsert(collectionName, { wait: true, points });
   }

   async function search(collectionName, vector, filter = null, limit = 10) {
     return client.search(collectionName, { vector, filter, limit, with_payload: true });
   }

   module.exports = { client, COLLECTIONS, initCollections, upsert, search };
   ```

2. Call `initCollections()` in `src/index.js` startup sequence.

---

### 2.2 Embeddings Client

**Goal:** Generate 1024-dim vectors for any text using Voyage AI (or fall back to a simple hash-based mock for offline dev).

**Steps:**

1. Create `src/ai/embeddings.js`:
   ```javascript
   const axios = require('axios');

   async function embed(texts) {
     // texts: string[] — batch up to 128 at a time
     const response = await axios.post(
       'https://api.voyageai.com/v1/embeddings',
       { input: texts, model: 'voyage-code-2' },
       { headers: { Authorization: `Bearer ${process.env.VOYAGE_API_KEY}` } }
     );
     return response.data.data.map(d => d.embedding);  // float32[][]
   }

   async function embedOne(text) {
     const [vec] = await embed([text]);
     return vec;
   }

   module.exports = { embed, embedOne };
   ```

   > **Note:** If Voyage API key is not available, replace with a call to `client.embeddings.create()` using the Anthropic SDK's `text_embedding_3_small` model as a fallback. The dimension will differ — update `VECTOR_SIZE` accordingly.

2. Add `VOYAGE_API_KEY` to `.env`.

---

### 2.3 GitHub Client

**Goal:** Authenticated Octokit instance with rate limit awareness.

**Steps:**

1. Create `src/github/client.js`:
   ```javascript
   const { Octokit } = require('@octokit/rest');
   const { graphql } = require('@octokit/graphql');

   const octokit = new Octokit({
     auth: process.env.GITHUB_TOKEN,
     throttle: {
       onRateLimit: (retryAfter, options) => {
         console.warn(`Rate limited. Retrying after ${retryAfter}s`);
         return options.request.retryCount < 2;
       },
       onSecondaryRateLimit: (retryAfter, options) => {
         return options.request.retryCount < 2;
       },
     },
   });

   const gql = graphql.defaults({
     headers: { authorization: `token ${process.env.GITHUB_TOKEN}` },
   });

   module.exports = { octokit, gql };
   ```

---

### 2.4 Org Topology Ingestion

**Goal:** Fetch all teams, members, and repos from GitHub and persist to SQLite. Build the `orgTopology` in-memory cache.

**Steps:**

1. Create `src/ingestion/orgTopology.js` with a `bootstrapOrgTopology()` function that:
   - Calls `GET /orgs/{org}/teams` → paginates all teams
   - For each team: calls `GET /orgs/{org}/teams/{slug}/members` and `GET /orgs/{org}/teams/{slug}/repos`
   - Calls `users.list` from Slack MCP / Slack API to get all workspace members
   - Fuzzy-matches GitHub email/login to Slack user IDs (normalize to lowercase, strip dots)
   - Upserts everything into SQLite: `orgs`, `teams`, `members`, `team_members`, `repos` tables

2. Create `src/cache/orgTopology.js` — loads from SQLite into the in-memory Maps structure from §4.2 of IMPLEMENTATION_PLAN.md. Called after every ingestion run.

3. Wire into startup: call `bootstrapOrgTopology()` if `orgs` table is empty, else load from SQLite.

**Checkpoint:** After running, `SELECT COUNT(*) FROM repos` in the DB returns the actual repo count.

---

### 2.5 Repo Knowledge Indexing

**Goal:** For every repo, fetch key files, run Claude analysis, generate embeddings, store in SQLite + Qdrant.

**Steps:**

1. Create `src/ingestion/repoIndexer.js` with `indexRepo(repoFullName)`:

   ```
   a. Fetch README.md via GitHub API (GET /repos/{owner}/{repo}/contents/README.md)
   b. Fetch package.json / go.mod / pom.xml (detect language, get deps)
   c. Fetch route files: search repo for files matching pattern
      GET /search/code?q=repo:{fullName}+filename:routes OR filename:controllers
      (fallback: fetch repo tree, filter by path keyword)
   d. Concatenate files into a single context string (cap at 50k tokens)
   e. Send to Claude claude-sonnet-4-6 with the prompt from §5.3 of IMPLEMENTATION_PLAN.md
   f. Parse JSON response: summary, api_endpoints, external_dependencies, key_topics
   g. UPDATE repos SET ai_summary=?, api_surface=? WHERE id=?
   h. INSERT api_endpoints into repo_api_endpoints table
   i. Generate embedding for ai_summary → upsert into Qdrant repo_summaries collection
   j. Chunk route files (500 tokens, 50-token overlap) → embed each chunk → upsert into code_chunks
   ```

2. Create `src/ingestion/batchIndexer.js` — iterates over all repos in `repos` table, calls `indexRepo()` with a concurrency limit of 5 (use `p-limit` or a manual semaphore to avoid GitHub rate limits).

3. Add a cron job in `src/index.js`:
   ```javascript
   cron.schedule('0 3 * * 0', () => batchIndexAllRepos());  // Sunday 3am
   ```

**Checkpoint:** After running, `SELECT COUNT(*) FROM repo_api_endpoints` returns endpoints; Qdrant `repo_summaries` collection has documents.

---

### 2.6 Org Lookup Feature (Basic Q&A from Knowledge Base)

**Goal:** Bot can answer "who owns X?" and "what does Y do?" questions from the indexed data. This validates the full pipeline before building complex features.

**Steps:**

1. Create `src/features/orgLookup.js`:
   - Extract service name from message text (Claude or regex)
   - Semantic search in Qdrant `repo_summaries` with the query
   - Return top match: team name, Slack channel, repo link, AI summary
   - Format as a Block Kit `section` message

2. Wire `ORG_LOOKUP` intent in the dispatcher to this handler.

**Checkpoint:** `@contextbridge who owns auth-service` → bot replies with the owning team, channel, and a one-line summary of what the service does.

---

### 2.7 Expertise Index

**Goal:** Pre-compute per-author commit counts per topic, stored in `expertise_scores` table.

**Steps:**

1. Create `src/ingestion/expertiseIndexer.js`:
   - For each repo: fetch last 90 days of commits via `GET /repos/{owner}/{repo}/commits`
   - For each commit: fetch changed files list
   - Use keyword rules (then Claude for ambiguous cases) to tag commits with topic labels
   - Accumulate per `(author, topic)` counts in a Map
   - Bulk upsert into `expertise_scores` table
   - Embed commit messages → insert into Qdrant `commit_messages` collection

2. Schedule: `cron.schedule('0 2 * * *', refreshExpertiseIndex)` (daily at 2am)

---

### Phase 2 Exit Criteria

| Check | Status |
|---|---|
| All org teams and members persisted in SQLite | ✓ |
| All repos analyzed, `ai_summary` populated | ✓ |
| `repo_summaries` Qdrant collection populated | ✓ |
| `code_chunks` Qdrant collection populated | ✓ |
| `expertise_scores` table has data | ✓ |
| `@contextbridge who owns [real repo name]` returns correct team | ✓ |

---

## Phase 3 — Core Reactive Features
**Duration:** Days 3–4 (~ 12 hours)  
**Deliverable:** Features 1 (Breaking Change Alerts) and 2 (Incident Command Mode) are fully working. This is the highest-impact pair for the hackathon demo.

---

### 3.1 GitHub Webhook Server

**Goal:** Express endpoint that receives GitHub webhooks, validates HMAC signatures, and enqueues events for processing.

**Steps:**

1. Add Express to `src/index.js` alongside the Bolt app:
   ```javascript
   const express = require('express');
   const expressApp = express();
   expressApp.use(express.raw({ type: 'application/json' }));  // raw body for HMAC
   expressApp.listen(3001, () => logger.info('Webhook server on :3001'));
   ```

2. Create `src/webhooks/githubWebhook.js`:
   ```javascript
   const crypto = require('crypto');

   function verifySignature(req) {
     const sig = req.headers['x-hub-signature-256'];
     const computed = 'sha256=' + crypto
       .createHmac('sha256', process.env.GITHUB_WEBHOOK_SECRET)
       .update(req.body)
       .digest('hex');
     return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(computed));
   }

   expressApp.post('/webhooks/github', (req, res) => {
     if (!verifySignature(req)) return res.status(401).send('Invalid signature');
     res.status(200).send('ok');  // respond immediately — process async

     const event = req.headers['x-github-event'];
     const payload = JSON.parse(req.body);
     processGitHubEvent(event, payload).catch(logger.error);
   });
   ```

3. Write `processGitHubEvent(event, payload)`:
   - Route `pull_request` with `action: 'closed'` and `merged: true` → `handleMergedPR`
   - Route `push` to default branch → `handleDirectPush`
   - Store raw event in `webhook_events` table for deduplication

4. Register webhook in GitHub repo settings:
   - URL: your server IP/domain `:3001/webhooks/github`
   - For local dev: use `ngrok http 3001` to get a public URL
   - Events: Pushes, Pull requests

---

### 3.2 Feature 1 — Proactive Breaking Change Alerts

**Goal:** When a PR merges that changes API surface files, automatically DM affected team channels before they discover it in production.

**Steps:**

1. Create `src/features/breakingChangeDetector.js` with `handleMergedPR(payload)`:

   ```
   Step 1 — Extract PR info
     repo = payload.repository.full_name
     base = payload.pull_request.base.sha
     head = payload.pull_request.merge_commit_sha
     pr_url = payload.pull_request.html_url

   Step 2 — Fetch the diff
     GET /repos/{owner}/{repo}/compare/{base}...{head}
     Filter files: only those matching routes/, controllers/, api/, *.proto, openapi.yaml, swagger.json

   Step 3 — Check if API surface changed
     If no matching files: return (nothing to alert)

   Step 4 — Extract changed endpoints (Claude claude-sonnet-4-6)
     Prompt: see §6.1 of IMPLEMENTATION_PLAN.md
     Returns: [{method, path, change_type, old_signature, new_signature, breaking}]

   Step 5 — Find all callers across org
     For each changed endpoint:
       a. Semantic search: Qdrant code_chunks, query = "{method} {path}", filter repo != source
       b. Exact string search: GET /search/code?q={path}+org:{org} (GitHub Code Search)
     Merge + deduplicate by (repo, file, line)

   Step 6 — Map to teams
     callerRepo → orgTopology.repoToTeam → team channel ID

   Step 7 — Skip self-references
     If caller team == changed repo's team: skip

   Step 8 — Post Block Kit alert to each affected channel
     Use the Block Kit format from §6.1 of IMPLEMENTATION_PLAN.md
     Include: Snooze and Acknowledge buttons
     Store message_ts in DB for button handler

   Step 9 — Update service_dependencies table
     Upsert new caller→callee edges discovered in Step 5
   ```

2. Create `src/slack/handlers/alertActions.js`:
   - Handle `action_id: 'snooze_alert'`: set a timer, update message to show "Snoozed until {time}"
   - Handle `action_id: 'ack_alert'`: mark alert as acknowledged in DB, update message style

**Checkpoint:** Merge a test PR that changes a route file → within 30 seconds, the bot posts a breaking change alert in the correct team channel.

---

### 3.3 Feature 2 — Incident Command Mode

**Goal:** `@contextbridge incident: auth service 503` → returns a complete incident brief in under 5 seconds.

**Steps:**

1. Create `src/features/incidentCommand.js` with `handleIncident(event)`:

   ```
   Step 1 — Parse service + error from message text (Claude haiku — fast)
     Returns: {service: 'auth service', error: '503', confidence: 0.9}

   Step 2 — Resolve service to repo (< 200ms)
     a. Exact match: SELECT * FROM repos WHERE name LIKE '%{service}%'
     b. Fuzzy: Qdrant repo_summaries semantic search, query = service name
     Return top match + confidence

   Step 3 — Find owning team
     orgTopology.repoToTeam.get(repoFullName) → teamId → team object

   Step 4 — Get on-call engineer (PagerDuty)
     src/integrations/pagerduty.js: getCurrentOnCall(team.pagerdutyServiceId)
     If not configured: return team.leadMemberId from members table

   Step 5 — Build downstream dependency list
     Query: SELECT * FROM service_dependencies WHERE callee_repo_id = resolvedRepoId
     Recursively expand 2 levels: repeat query with new callee_repo_ids
     Deduplicate, sort by dependency_type (direct first)

   Step 6 — Fetch last 3 deployments
     GET /repos/{owner}/{repo}/deployments?per_page=3
     OR GET /repos/{owner}/{repo}/releases?per_page=3

   Step 7 — Runbook lookup
     Qdrant repo_summaries + code_chunks search: query = "{repoName} runbook"
     Also search Notion/Confluence if configured

   Step 8 — Assemble incident brief (Claude claude-sonnet-4-6)
     Compile all gathered data → generate structured natural-language brief
     Include impact assessment, suggested first steps

   Step 9 — Post Block Kit incident brief to requesting channel
     Format: see §6.2 of IMPLEMENTATION_PLAN.md
     Actions: Send Broadcast, Page On-Call, Open Runbook, Mark Resolved
   ```

2. Create `src/slack/handlers/incidentActions.js`:
   - Handle `action_id: 'send_incident_broadcast'`: post draft broadcast to all impacted team channels
   - Handle `action_id: 'resolve_incident'`: update incidents table, post resolution message
   - Handle `action_id: 'page_oncall'`: open PagerDuty URL (link button — no server action needed)

**Checkpoint:** `@contextbridge incident: [real service name] 503` → complete incident brief returned within 5 seconds.

---

### Phase 3 Exit Criteria

| Check | Status |
|---|---|
| GitHub webhook endpoint validates HMAC correctly | ✓ |
| Merging a PR with route file changes triggers a Slack alert | ✓ |
| Alert includes correct affected teams and file links | ✓ |
| Snooze/Acknowledge buttons work on alert messages | ✓ |
| `@contextbridge incident: X` returns owning team + on-call | ✓ |
| Downstream dependency list is populated | ✓ |
| Broadcast button posts to all impacted channels | ✓ |

---

## Phase 4 — Query & Analysis Features
**Duration:** Day 5 (~ 8 hours)  
**Deliverable:** Features 3 (Change Impact Analyzer) and 4 (Expertise Finder) are working.

---

### 4.1 Feature 3 — Change Impact Analyzer

**Goal:** `@contextbridge analyze impact of changing UserProfile API` → full blast radius report with file links and team contacts.

**Steps:**

1. Create `src/features/changeImpactAnalyzer.js` with `analyzeImpact(event)`:

   ```
   Step 1 — Extract change target (Claude claude-sonnet-4-6)
     Returns: {change_target: 'UserProfile API response', change_type: 'api_change',
               entities: ['UserProfile', 'API'], confidence: 0.95}

   Step 2 — Find matching endpoints in DB
     a. SELECT * FROM repo_api_endpoints WHERE path LIKE '%{entity}%'
     b. Qdrant repo_summaries semantic search for entity
     If multiple matches: post a clarification message with button choices,
     wait for user selection before continuing

   Step 3 — Find all callers
     a. Query service_dependencies: WHERE endpoint_id IN (matched_ids)
     b. Qdrant code_chunks semantic search: query = "{method} {path}"
     c. GitHub Code Search: GET /search/code?q={path}+org:{org}
     Merge, deduplicate by (repo, file, line)

   Step 4 — Build GitHub file deep links
     For each (repo, file, line):
     https://github.com/{fullName}/blob/{branch}/{filePath}#L{line}

   Step 5 — Map to teams + classify severity
     direct + breaking = CRITICAL (🔴)
     direct + additive = MEDIUM (🟡)
     transitive = LOW (🟢)

   Step 6 — Generate per-team heads-up message templates (Claude haiku)
     One short, personalized message per affected team

   Step 7 — Post impact report
     Block Kit format from §6.3 of IMPLEMENTATION_PLAN.md
     Action button: "Send Heads-Up to All Teams"
   ```

2. Handle `action_id: 'send_impact_headsup'`: iterate over affected teams, post personalized message to each team channel.

3. Handle ambiguity: if `confidence < 0.7` on entity extraction, post 3 candidates as inline buttons and handle the selection as a separate action.

**Checkpoint:** `@contextbridge blast radius of changing [real endpoint]` → correct affected repos listed with file links and severity ratings.

---

### 4.2 Feature 4 — Expertise Finder

**Goal:** `@contextbridge who knows Kafka best?` → ranked list of top 3 experts with commit evidence.

**Steps:**

1. Create `src/features/expertiseFinder.js` with `findExperts(event)`:

   ```
   Step 1 — Extract topic (Claude haiku)
     Returns: {topic: 'Kafka consumer groups', normalized_topic: 'kafka',
               scope: 'org'}

   Step 2 — Commit-based expertise query
     a. Qdrant commit_messages semantic search: query = topic
     b. Aggregate: Map<author_id, {count, recent_count, repos}>
     c. Cross-reference with expertise_scores table for pre-computed scores

   Step 3 — PR review expertise (GitHub GraphQL)
     Query: PRs in last 6 months where title/body contains topic keywords
     GraphQL query (see §8.3 of IMPLEMENTATION_PLAN.md)
     Aggregate by reviewer login

   Step 4 — Slack message expertise
     Qdrant slack_messages semantic search: query = topic, filter is_answer = true
     Aggregate by user_id

   Step 5 — Score and rank
     total = (commit_score * 0.5) + (review_score * 0.3) + (slack_score * 0.2)
     Sort descending, take top 3
     Resolve GitHub logins → Slack handles via members table

   Step 6 — Generate rationale per expert (Claude haiku)
     One sentence per expert based on their evidence

   Step 7 — Post expert list
     Block Kit format from §6.4 of IMPLEMENTATION_PLAN.md
     Action buttons: "DM @expert" and "Ask in #channel"
   ```

2. Handle the `DM @expert` button: open a DM with the expert and pre-fill with the user's question.

3. Handle broad/vague topics: if `normalized_topic` matches more than 50 experts at similar score, ask the user to narrow down.

**Checkpoint:** `@contextbridge who knows [real topic in your org]` → correct expert returned with their commit count evidence.

---

### Phase 4 Exit Criteria

| Check | Status |
|---|---|
| Impact analyzer correctly identifies callers of a real endpoint | ✓ |
| File deep links are correct and clickable | ✓ |
| Severity classification (CRITICAL/MEDIUM/LOW) is accurate | ✓ |
| "Send Heads-Up" button posts to all identified team channels | ✓ |
| Expertise finder returns ranked experts for a known topic | ✓ |
| Expert rationale is accurate and evidence-backed | ✓ |
| "DM Expert" button works | ✓ |

---

## Phase 5 — Advanced Features, Polish & Demo Prep
**Duration:** Days 6–7 (~ 12 hours)  
**Deliverable:** All 6 features working; demo script validated; Docker deployment running; error handling robust.

---

### 5.1 Feature 5 — RFC & Design Doc Routing

**Goal:** `@contextbridge review this RFC [google docs url]` → stakeholder list with missing reviewer detection.

**Steps:**

1. Create integrations (if not already done):
   - `src/integrations/googleDocs.js` — service account auth + document text extraction (see §11.2)
   - `src/integrations/notion.js` — Notion SDK page content fetch (see §11.3)
   - `src/integrations/confluence.js` — Atlassian REST API content fetch (see §11.4)

2. Create a URL router `src/integrations/docFetcher.js`:
   ```javascript
   async function fetchDocContent(url) {
     if (url.includes('docs.google.com')) return fetchGoogleDoc(url);
     if (url.includes('notion.so')) return fetchNotionPage(url);
     if (url.includes('atlassian.net')) return fetchConfluencePage(url);
     throw new Error(`Unsupported document URL: ${url}`);
   }
   ```

3. Create `src/features/rfcRouter.js` with `routeRFC(event)`:

   ```
   Step 1 — Extract document URL from message (regex)
     If no URL found: reply "Please share the document URL with your request"

   Step 2 — Fetch document content via docFetcher

   Step 3 — Entity extraction (Claude claude-sonnet-4-6)
     Prompt: extract services_mentioned, teams_implicated, technical_topics,
     reviewer_hints, missing_stakeholder_hints
     (see §6.5 of IMPLEMENTATION_PLAN.md for full prompt)

   Step 4 — Map services to teams via orgTopology
     For each service_mentioned: lookup in repos by name similarity
     → get owning team, team lead Slack handle

   Step 5 — Missing stakeholder detection
     Rules (applied to technical_topics + reviewer_hints):
     - "user data" | "PII" | "privacy" → Security team
     - "database schema" | "migration" → Platform/DBA team
     - "public API" | "external" → DevEx team
     - "mobile" | "iOS" | "Android" → Mobile team
     - services mentioned but team not in reviewer list → flag as missing
     Also: Claude reasoning pass: "Given these topics, which team types are missing?"

   Step 6 — Generate review request messages (Claude haiku)
     One personalized message per stakeholder team

   Step 7 — Post RFC routing report
     Format: see §6.5 of IMPLEMENTATION_PLAN.md
     Action buttons: "Send Review Requests to All" and "Copy Stakeholder List"
   ```

4. Handle `action_id: 'send_review_requests'`: post each generated review request to the respective team channel.

**Checkpoint:** Share a real Google Doc URL → bot returns correct stakeholder teams for the doc content.

---

### 5.2 Feature 6 — Project Kickoff Assistant

**Goal:** `@contextbridge I'm building a real-time notification system that hooks into payments and user profiles` → complete kickoff package.

**Steps:**

1. Create `src/features/kickoffAssistant.js` with `handleKickoff(event)`:

   ```
   Step 1 — Extract project description entities (Claude claude-sonnet-4-6)
     Returns: {
       project_name: "real-time notification system",
       systems_mentioned: ["payments", "user profiles", "event bus"],
       capabilities_needed: ["messaging", "real-time", "push notifications"],
       scope: "new feature"
     }

   Step 2 — Map systems to teams
     For each system_mentioned: semantic search in repo_summaries
     → get owning team + lead + Slack channel

   Step 3 — Find reusable services
     Qdrant semantic search: query = capabilities_needed joined as string
     Look for repos whose ai_summary mentions these capabilities
     Filter: only repos not already identified as dependencies
     → surface top 3 with brief description and team owner

   Step 4 — Conflict detection (if Jira integrated)
     Search Jira API for epics containing system_mentioned keywords
     Return active epics that may overlap
     (If Jira not configured: note "Jira not connected — check manually")

   Step 5 — Generate stakeholder contacts
     For each relevant team: team lead name + Slack handle + channel

   Step 6 — Generate kickoff messages (Claude claude-sonnet-4-6)
     One personalized kickoff message per team channel
     Include: what you're building, why you're reaching out, what you need from them

   Step 7 — Generate kickoff meeting agenda (Claude haiku)
     Suggested agenda based on the dependency map

   Step 8 — Post kickoff brief
     Format: see §6.6 of IMPLEMENTATION_PLAN.md
     Action buttons: "Send Kickoff Messages to All Teams", "Copy Meeting Agenda"
   ```

2. Handle `action_id: 'send_kickoff_messages'`: post each personalized kickoff message to the respective team channel.

**Checkpoint:** `@contextbridge I'm building [real project description]` → correct teams returned, personalized kickoff messages ready to send.

---

### 5.3 Error Handling & Resilience

**Goal:** No unhandled promise rejections; graceful degradation when external services are down.

**Steps:**

1. Wrap all external API calls in try/catch with specific error messages:
   - GitHub rate limit (403/429): return cached data with staleness warning
   - Qdrant offline: fall back to SQLite text search only, note degraded mode
   - Claude API timeout: return a simplified response without AI generation
   - Slack API errors: log and retry once with exponential backoff

2. Add a health check endpoint: `GET /health` → returns status of all integrations (GitHub, Qdrant, Slack, Claude).

3. Add input validation on all `app_mention` handlers:
   - Max message length: 2000 chars (truncate with warning)
   - Rate limit per user: max 10 requests/minute (track in `node-cache`)

---

### 5.4 Response Quality Polish

**Goal:** All messages look polished for the demo. No raw IDs, no placeholder text, no broken links.

**Steps:**

1. Audit every Block Kit message against the formats in §6.x of IMPLEMENTATION_PLAN.md.
2. Replace all raw user IDs with `<@U...>` Slack mentions so names render correctly.
3. Replace all raw channel IDs with `<#C...>` Slack channel links.
4. Ensure all GitHub URLs use the correct default branch (not hardcoded `main`).
5. Add a `context` block at the bottom of every response showing:
   ```
   Powered by ContextBridge · Data last refreshed: {timestamp} · /cb-help for all commands
   ```

---

### 5.5 Docker Deployment

**Goal:** Single `docker-compose up` command starts the entire system.

**Steps:**

1. Write `Dockerfile`:
   ```dockerfile
   FROM node:20-alpine
   WORKDIR /app
   COPY package*.json ./
   RUN npm ci --only=production
   COPY src/ ./src/
   COPY .env .env
   EXPOSE 3001
   CMD ["node", "src/index.js"]
   ```

2. Update `docker-compose.yml`:
   ```yaml
   services:
     qdrant:
       image: qdrant/qdrant
       ports: ["6333:6333"]
       volumes: ["./qdrant_data:/qdrant/storage"]

     contextbridge:
       build: .
       ports: ["3001:3001"]
       depends_on: [qdrant]
       env_file: .env
       environment:
         - QDRANT_URL=http://qdrant:6333
       volumes:
         - ./contextbridge.db:/app/contextbridge.db
   ```

3. `docker-compose up --build` → both services start, bot comes online.

---

### 5.6 Demo Script

**Goal:** A rehearsed, tight 5-minute demo that shows all 6 features with real data.

**Sequence:**

```
1. [Proactive] Merge a prepared test PR that changes a route file
   → show the alert appearing automatically in the team channel
   → click Acknowledge

2. [Incident] @contextbridge incident: auth-service 503
   → show full brief with on-call, downstream impact, last deployments
   → click "Send Broadcast" → messages appear in impacted channels

3. [Impact] @contextbridge analyze impact of changing UserProfile API response
   → show blast radius with file links and severity ratings
   → click "Send Heads-Up to All Teams"

4. [Expertise] @contextbridge who knows Kafka best?
   → show ranked expert list with commit evidence
   → click "DM @expert"

5. [RFC] @contextbridge review this RFC [share a real doc URL]
   → show stakeholder list with missing reviewer flagged

6. [Kickoff] @contextbridge I'm building a notification system using payments and user events
   → show team map, reusable services, draft kickoff messages
   → click "Send Kickoff Messages"
```

---

### Phase 5 Exit Criteria

| Check | Status |
|---|---|
| All 6 features respond correctly in Slack | ✓ |
| RFC routing correctly reads a Google Doc | ✓ |
| Kickoff assistant identifies reusable services | ✓ |
| `docker-compose up` starts the full system | ✓ |
| `GET /health` returns all-green status | ✓ |
| Demo script runs end-to-end without errors | ✓ |
| No unhandled promise rejections under test load | ✓ |

---

## Build Order Summary

```
Day 1  Phase 1  Foundation
         ├── 1.1  Project scaffold + dependencies
         ├── 1.2  SQLite + full schema
         ├── 1.3  Slack bot (Socket Mode) + @mention handler
         └── 1.4  Intent classifier (Claude haiku)

Day 2  Phase 2  Knowledge Ingestion
         ├── 2.1  Qdrant collections setup
         ├── 2.2  Embeddings client (Voyage AI)
         ├── 2.3  GitHub Octokit client
         ├── 2.4  Org topology ingestion (GitHub → SQLite)
         ├── 2.5  Repo knowledge indexing (Claude → Qdrant)
         ├── 2.6  Org Lookup feature (validate pipeline)
         └── 2.7  Expertise index (commit history)

Day 3  Phase 3  Core Reactive Features (part 1)
         ├── 3.1  GitHub webhook server + HMAC validation
         └── 3.2  Feature 1: Breaking Change Alerts (webhook-driven)

Day 4  Phase 3  Core Reactive Features (part 2)
         └── 3.3  Feature 2: Incident Command Mode

Day 5  Phase 4  Query Features
         ├── 4.1  Feature 3: Change Impact Analyzer
         └── 4.2  Feature 4: Expertise Finder

Day 6  Phase 5  Advanced Features
         ├── 5.1  Feature 5: RFC & Design Doc Routing
         └── 5.2  Feature 6: Project Kickoff Assistant

Day 7  Phase 5  Polish & Deploy
         ├── 5.3  Error handling & resilience
         ├── 5.4  Response quality polish
         ├── 5.5  Docker deployment
         └── 5.6  Demo script rehearsal
```

---

## Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| GitHub rate limit (5000 req/hr) | High | High | Cache all GitHub responses, batch ingestion with delays, use GraphQL to reduce round trips |
| Voyage AI API unavailable | Low | Medium | Fall back to Anthropic embeddings; pre-download dimension size |
| Large org with 100+ repos → slow initial ingestion | Medium | Low | Parallelize with concurrency cap 5; show progress; bot is usable after Phase 2.4 even while 2.5 runs |
| Qdrant Docker unavailable on demo machine | Low | High | Run `docker-compose up -d qdrant` before demo; have a SQLite-only fallback path for org lookup |
| Slack Socket Mode reconnect on network blip | Medium | High | Bolt handles auto-reconnect; add `uncaughtException` handler to restart gracefully |
| Claude API timeout (> 10s) | Low | Medium | Set `timeout: 8000` on all Claude calls; return a simplified cached response on timeout |
| GitHub webhook not reachable locally | Medium | High | Use ngrok for demo; have a manual trigger endpoint `POST /test/breaking-change` as fallback |

---

## Environment Variables Reference

```bash
# Required — Slack
SLACK_BOT_TOKEN=xoxb-...              # Bot User OAuth Token
SLACK_APP_TOKEN=xapp-...              # App-Level Token (Socket Mode)
SLACK_SIGNING_SECRET=...              # From app settings
SLACK_TEAM_ID=T0BDN3DR4HL            # Workspace team ID

# Required — AI
ANTHROPIC_API_KEY=sk-ant-...
VOYAGE_API_KEY=pa-...                 # Or leave blank to use Anthropic embeddings fallback

# Required — GitHub
GITHUB_TOKEN=ghp_...                  # Fine-grained PAT with read:org, repo, read:user
GITHUB_ORG=your-github-org-name
GITHUB_WEBHOOK_SECRET=random-secret   # Must match what you set in GitHub webhook settings

# Required — Database
DB_PATH=./contextbridge.db            # SQLite file path
QDRANT_URL=http://localhost:6333      # Use http://qdrant:6333 inside Docker

# Optional — External Services
PAGERDUTY_API_KEY=...
NOTION_API_KEY=...
GOOGLE_SERVICE_ACCOUNT_KEY_PATH=./google-service-account.json
CONFLUENCE_BASE_URL=https://your-org.atlassian.net
CONFLUENCE_USER=your@email.com
CONFLUENCE_API_TOKEN=...
```

---

*End of Phase-Wise Implementation Plan*  
*See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for full architecture details, data model DDL, Block Kit JSON, and Claude prompt templates.*
