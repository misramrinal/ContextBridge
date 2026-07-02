# ContextBridge — AI-Powered Cross-Team Dependency Agent
## Complete Technical Implementation Plan
### Slack Hackathon 2026 · Slack Agents for Organizations Track

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [High-Level Architecture](#2-high-level-architecture)
3. [Technology Stack](#3-technology-stack)
4. [Data Model](#4-data-model)
5. [Core Knowledge Ingestion Pipeline](#5-core-knowledge-ingestion-pipeline)
6. [Feature Implementation Details](#6-feature-implementation-details)
   - 6.1 Proactive Breaking Change Alerts
   - 6.2 Incident Command Mode
   - 6.3 Change Impact Analyzer
   - 6.4 Expertise Finder
   - 6.5 RFC & Design Doc Routing
   - 6.6 Project Kickoff Assistant
7. [Slack Integration Layer](#7-slack-integration-layer)
8. [GitHub Integration Layer](#8-github-integration-layer)
9. [AI/LLM Integration](#9-aillm-integration)
10. [Knowledge Base Architecture](#10-knowledge-base-architecture)
11. [API & Service Integrations](#11-api--service-integrations)
12. [Security & Auth](#12-security--auth)
13. [Deployment Architecture](#13-deployment-architecture)
14. [Development Phases / Build Order](#14-development-phases--build-order)
15. [File / Folder Structure](#15-file--folder-structure)

---

## 1. Project Overview

### What is ContextBridge?

ContextBridge is a Slack-native AI agent that acts as the living knowledge brain of an engineering organization. It ingests the complete organizational topology — every team, every team member, every GitHub repository — and builds an AI-generated semantic understanding of what every codebase does, who owns it, and how services depend on each other.

Engineers interact with it via `@contextbridge` mentions in any Slack channel. They ask questions in plain English and receive structured, actionable responses in seconds — without pinging teammates, scheduling meetings, or hunting through wikis.

### Core Value Proposition

| Problem | ContextBridge Solution |
|---|---|
| "Who owns the auth service?" | Instant answer with team, lead, Slack channel, and repo link |
| "Will my PR break anything?" | Full blast-radius report before merge, not after incident |
| "Who knows Kafka best in our org?" | Ranked expert list with commit evidence and Slack handle |
| "Which teams do I need for this project?" | Complete stakeholder map generated from plain English description |
| "Auth is down — who do I call?" | Full incident brief in under 2 seconds |
| "Did I miss any stakeholders on this RFC?" | Missing stakeholder detection from document content |

### Hackathon Track Fit

ContextBridge is submitted under the **Slack Agents for Organizations** track. It uses:
- Slack's Events API for real-time message listening
- Slack's Web API for reading workspace topology (members, channels)
- Slack Block Kit for structured, actionable response formatting
- Claude AI (Anthropic) for semantic understanding, entity extraction, and natural language generation
- GitHub Webhooks + REST API for real-time code change detection
- A vector database for semantic cross-repo search

---

## 2. High-Level Architecture

### System Diagram

```
                        ┌─────────────────────────────────────────────────────────┐
                        │                    SLACK WORKSPACE                       │
                        │                                                           │
                        │   #team-payments     #team-identity     #team-platform   │
                        │        │                   │                   │         │
                        │        └──────────@contextbridge mention───────┘         │
                        └────────────────────────┬────────────────────────────────┘
                                                 │ Slack Events API (Socket Mode)
                                                 ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           CONTEXTBRIDGE CORE SERVER                              │
│                              (Node.js / Express)                                 │
│                                                                                  │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────────┐ │
│  │  Slack Event  │   │   Intent     │   │   Feature    │   │  Response        │ │
│  │   Handler    │──▶│  Classifier  │──▶│  Dispatcher  │──▶│  Formatter       │ │
│  │  (Socket     │   │  (Claude AI) │   │  (6 feature  │   │  (Block Kit)     │ │
│  │   Mode)      │   │              │   │   handlers)  │   │                  │ │
│  └──────────────┘   └──────────────┘   └──────────────┘   └──────────────────┘ │
│                                                │                                 │
│  ┌─────────────────────────────────────────────┼──────────────────────────────┐ │
│  │                     FEATURE SERVICES         │                              │ │
│  │  ┌─────────────┐  ┌─────────────┐  ┌───────┴────────┐  ┌───────────────┐  │ │
│  │  │  Breaking   │  │  Incident   │  │    Impact      │  │  Expertise    │  │ │
│  │  │  Change     │  │  Command    │  │    Analyzer    │  │  Finder       │  │ │
│  │  │  Detector   │  │  Mode       │  │                │  │               │  │ │
│  │  └─────────────┘  └─────────────┘  └────────────────┘  └───────────────┘  │ │
│  │  ┌─────────────┐  ┌─────────────┐                                          │ │
│  │  │  RFC        │  │  Kickoff    │                                           │ │
│  │  │  Router     │  │  Assistant  │                                           │ │
│  │  └─────────────┘  └─────────────┘                                          │ │
│  └─────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────────────┐ │
│  │                         KNOWLEDGE LAYER                                      │ │
│  │  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌─────────────┐  │ │
│  │  │  Org Graph   │   │  Vector DB   │   │  SQLite/     │   │   Cache     │  │ │
│  │  │  (topology)  │   │  (Qdrant /   │   │  PostgreSQL  │   │  (Redis /   │  │ │
│  │  │              │   │  ChromaDB)   │   │  (structured │   │  in-memory) │  │ │
│  │  │              │   │              │   │  metadata)   │   │             │  │ │
│  │  └──────────────┘   └──────────────┘   └──────────────┘   └─────────────┘  │ │
│  └─────────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────────┘
         │                    │                     │                  │
         ▼                    ▼                     ▼                  ▼
  ┌────────────┐    ┌──────────────────┐    ┌───────────┐    ┌────────────────┐
  │  GitHub    │    │   Claude API     │    │ PagerDuty │    │  Google Docs / │
  │  REST API  │    │  (Anthropic)     │    │   REST    │    │  Notion /      │
  │  GraphQL   │    │  claude-sonnet-4 │    │   API     │    │  Confluence    │
  │  Webhooks  │    │  Embeddings      │    │           │    │                │
  └────────────┘    └──────────────────┘    └───────────┘    └────────────────┘
```

### Request Flow (Happy Path)

```
1. Engineer types "@contextbridge who knows Kafka best?" in #team-payments
2. Slack Events API sends app_mention event to ContextBridge via Socket Mode
3. SlackEventHandler extracts text, channel, user, thread_ts
4. IntentClassifier (Claude) identifies feature: EXPERTISE_FINDER
5. FeatureDispatcher routes to ExpertiseFinderService
6. ExpertiseFinderService:
   a. Queries vector DB for "Kafka" semantic matches in commit/PR/message embeddings
   b. Queries GitHub API for commit history on matching files
   c. Queries local Slack message index for topic-answer patterns
   d. Scores and ranks engineers
7. ResponseFormatter builds Block Kit message with ranked experts
8. Slack API posts reply in thread (thread_ts preserved)
```

### Ingestion Pipeline Flow (Background)

```
┌─────────────────────────────────────────────────────────────────┐
│                     INGESTION SCHEDULER                          │
│  (runs on startup + cron: repos daily, members hourly)          │
│                                                                  │
│  GitHub API ──▶ fetch all org repos ──▶ clone/pull READMEs,    │
│                 package.json, API route files, schema files      │
│                         │                                        │
│                         ▼                                        │
│  Claude API ──▶ generate repo summary, extract API surfaces,    │
│                 identify dependencies, classify domain           │
│                         │                                        │
│                         ▼                                        │
│  Embeddings ──▶ embed summaries + code snippets ──▶ Qdrant      │
│                                                                  │
│  GitHub API ──▶ fetch commit history ──▶ build expertise index  │
│  Slack API  ──▶ fetch message history ──▶ build topic index     │
└─────────────────────────────────────────────────────────────────┘
```

---

## 3. Technology Stack

### Runtime & Framework

| Component | Technology | Why |
|---|---|---|
| Runtime | **Node.js 20 LTS** | Existing codebase is Node.js; excellent async I/O for webhook handling; large ecosystem |
| Web Framework | **Express.js 4.x** | Lightweight, well-understood, sufficient for webhook endpoints + REST API |
| Process Manager | **PM2** | Zero-downtime restarts, clustering, log rotation for production stability |

### Slack Integration

| Component | Technology | Why |
|---|---|---|
| Slack SDK | **@slack/bolt 3.x** | Official Slack framework; handles Socket Mode, Events API, Block Kit actions, slash commands in one package |
| Transport Mode | **Socket Mode** | No public URL required for hackathon; persistent WebSocket connection; simpler than ngrok or exposing HTTP webhooks during development |
| Message formatting | **Block Kit (JSON)** | Slack's native rich message format; supports buttons, sections, dividers, context blocks — required for interactive alerts |

### AI / LLM

| Component | Technology | Why |
|---|---|---|
| LLM | **Claude (Anthropic)** via `@anthropic-ai/sdk` | Best-in-class instruction following for complex org topology reasoning; 200k context window handles large repo files |
| Model (reasoning tasks) | `claude-sonnet-4-5` | Strong balance of speed and quality for intent classification, entity extraction, impact analysis |
| Model (fast responses) | `claude-haiku-4-5` | Low latency for simple slot-filling and lookup tasks (under 500ms) |
| Embeddings | **Voyage AI** (`voyage-code-2`) | Purpose-built for code semantic search; outperforms OpenAI embeddings on code-related tasks; used for cross-repo semantic matching |
| Embedding fallback | `claude-3-5-haiku` with `text_similarity` | If Voyage unavailable; Claude natively supports embedding via API |

### Vector Database

| Component | Technology | Why |
|---|---|---|
| Vector DB | **Qdrant** (self-hosted via Docker) | Open source, no cloud dependency for hackathon; excellent Node.js client (`@qdrant/js-client-rest`); supports filtering (filter by team, repo, type) alongside vector search |
| Collections | 4 collections: `repo_summaries`, `code_chunks`, `commit_messages`, `slack_messages` | Separate collections allow targeted search per feature |

### Structured Storage

| Component | Technology | Why |
|---|---|---|
| Relational DB | **SQLite** (via `better-sqlite3`) | Zero-dependency setup for hackathon; stores org graph, team metadata, member roster, dependency edges; can migrate to PostgreSQL for production |
| Schema migrations | **db-migrate** | Versioned schema changes; reproducible setup |
| In-process cache | **node-cache** | TTL-based in-memory cache for GitHub API responses (rate limit mitigation), Slack user profiles, PagerDuty schedules |

### GitHub Integration

| Component | Technology | Why |
|---|---|---|
| GitHub REST | **@octokit/rest** | Official GitHub client; handles pagination, rate limiting, auth |
| GitHub GraphQL | **@octokit/graphql** | More efficient for querying PR diffs, review history, and org member data in fewer round trips |
| Webhook listener | **Express route** + `@octokit/webhooks` | Validates webhook signatures (HMAC SHA-256); handles `push`, `pull_request`, `pull_request_review` events |

### External Service Clients

| Component | Technology | Why |
|---|---|---|
| PagerDuty | **node-pagerduty** or direct REST via `axios` | Fetch on-call schedules, escalation policies; lightweight direct REST call sufficient |
| Google Docs | **googleapis** (`@google/google-auth-library` + `google-api-nodejs-client`) | OAuth2 flow to read docs; parse document body for entity extraction |
| Notion | **@notionhq/client** | Official Notion SDK; fetch page content from shared links |
| Confluence | **confluence.js** | REST API client for Atlassian Confluence; fetch page content by URL |

### Utilities

| Component | Technology | Why |
|---|---|---|
| HTTP client | **axios** | Reliable HTTP client for external API calls not covered by dedicated SDKs |
| Job scheduling | **node-cron** | Lightweight cron for knowledge base refresh jobs |
| Environment config | **dotenv** | Secrets management from `.env` file |
| Logging | **pino** | Structured JSON logging; fast; supports log levels; production-appropriate |
| Validation | **zod** | Runtime schema validation for webhook payloads, API responses, config |
| Testing | **jest** + **supertest** | Unit and integration tests; supertest for Express route testing |
| Diff parsing | **parse-diff** | Parse unified diff format from GitHub API responses to extract changed lines |
| Git operations | **simple-git** | Programmatic git operations for local repo cloning during ingestion |

---

## 4. Data Model

### 4.1 SQLite Schema (Structured Metadata)

```sql
-- =============================================
-- ORG TOPOLOGY
-- =============================================

CREATE TABLE orgs (
  id          TEXT PRIMARY KEY,          -- GitHub org login, e.g. "acme-corp"
  name        TEXT NOT NULL,
  github_url  TEXT NOT NULL,
  slack_team_id TEXT,                    -- T0BDN3DR4HL
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE teams (
  id              TEXT PRIMARY KEY,      -- UUID generated internally
  org_id          TEXT NOT NULL REFERENCES orgs(id),
  name            TEXT NOT NULL,         -- "Team Payments"
  slug            TEXT NOT NULL,         -- "team-payments"
  slack_channel_id   TEXT,              -- "C0BD8MN03QX"
  slack_channel_name TEXT,              -- "#team-payments"
  lead_user_id    TEXT,                  -- FK to members.id
  description     TEXT,                  -- AI-generated team charter summary
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  UNIQUE(org_id, slug)
);

CREATE TABLE members (
  id              TEXT PRIMARY KEY,      -- GitHub login, e.g. "ravi-kumar"
  github_login    TEXT NOT NULL UNIQUE,
  slack_user_id   TEXT,                  -- "U0BDJ221NJF"
  slack_handle    TEXT,                  -- "@ravi"
  display_name    TEXT NOT NULL,
  email           TEXT,
  avatar_url      TEXT,
  team_id         TEXT REFERENCES teams(id),
  role            TEXT,                  -- "lead" | "senior" | "engineer" | "pm"
  pagerduty_user_id TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE team_members (
  team_id     TEXT NOT NULL REFERENCES teams(id),
  member_id   TEXT NOT NULL REFERENCES members(id),
  joined_at   INTEGER NOT NULL,
  PRIMARY KEY (team_id, member_id)
);

-- =============================================
-- REPOSITORIES
-- =============================================

CREATE TABLE repos (
  id              TEXT PRIMARY KEY,      -- "org/repo-name"
  org_id          TEXT NOT NULL REFERENCES orgs(id),
  team_id         TEXT REFERENCES teams(id),
  name            TEXT NOT NULL,         -- "order-service"
  full_name       TEXT NOT NULL UNIQUE,  -- "acme-corp/order-service"
  github_url      TEXT NOT NULL,
  default_branch  TEXT NOT NULL DEFAULT 'main',
  language        TEXT,                  -- primary language
  description     TEXT,                  -- GitHub repo description
  ai_summary      TEXT,                  -- Claude-generated summary
  api_surface     TEXT,                  -- JSON: extracted endpoints
  dependencies    TEXT,                  -- JSON: package.json deps
  last_ingested_at INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE repo_api_endpoints (
  id          TEXT PRIMARY KEY,          -- UUID
  repo_id     TEXT NOT NULL REFERENCES repos(id),
  method      TEXT NOT NULL,             -- "GET" | "POST" | "PUT" | "DELETE"
  path        TEXT NOT NULL,             -- "/api/v1/refund"
  description TEXT,                      -- AI-extracted description
  parameters  TEXT,                      -- JSON array of {name, type, required}
  response    TEXT,                      -- JSON schema of response
  file_path   TEXT,                      -- file where endpoint is defined
  line_number INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE(repo_id, method, path)
);

-- =============================================
-- DEPENDENCY GRAPH
-- =============================================

CREATE TABLE service_dependencies (
  id              TEXT PRIMARY KEY,      -- UUID
  caller_repo_id  TEXT NOT NULL REFERENCES repos(id),
  callee_repo_id  TEXT NOT NULL REFERENCES repos(id),
  endpoint_id     TEXT REFERENCES repo_api_endpoints(id),
  caller_file     TEXT,                  -- file in caller repo making the call
  caller_line     INTEGER,
  dependency_type TEXT NOT NULL,         -- "http_call" | "sdk_import" | "event_consumer" | "db_shared"
  confidence      REAL NOT NULL DEFAULT 1.0,  -- 0.0-1.0 from AI extraction
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

-- =============================================
-- EXPERTISE INDEX
-- =============================================

CREATE TABLE expertise_scores (
  id              TEXT PRIMARY KEY,      -- UUID
  member_id       TEXT NOT NULL REFERENCES members(id),
  topic           TEXT NOT NULL,         -- "kafka", "postgres", "auth", "payments"
  commit_score    REAL NOT NULL DEFAULT 0,   -- weighted commit count
  review_score    REAL NOT NULL DEFAULT 0,   -- weighted review count
  slack_score     REAL NOT NULL DEFAULT 0,   -- answer frequency score
  total_score     REAL NOT NULL DEFAULT 0,   -- combined weighted score
  commit_count    INTEGER NOT NULL DEFAULT 0,
  review_count    INTEGER NOT NULL DEFAULT 0,
  evidence        TEXT,                  -- JSON: top repos, top files
  last_computed_at INTEGER NOT NULL,
  UNIQUE(member_id, topic)
);

-- =============================================
-- KNOWLEDGE BASE EVENTS
-- =============================================

CREATE TABLE ingestion_runs (
  id          TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,             -- "repo" | "org" | "members"
  target_id   TEXT NOT NULL,
  status      TEXT NOT NULL,             -- "running" | "completed" | "failed"
  started_at  INTEGER NOT NULL,
  finished_at INTEGER,
  error       TEXT,
  records_processed INTEGER DEFAULT 0
);

CREATE TABLE webhook_events (
  id          TEXT PRIMARY KEY,          -- GitHub delivery ID
  event_type  TEXT NOT NULL,             -- "push" | "pull_request"
  repo_full_name TEXT NOT NULL,
  payload     TEXT NOT NULL,             -- raw JSON
  processed   INTEGER NOT NULL DEFAULT 0,  -- 0 = pending, 1 = done
  created_at  INTEGER NOT NULL
);

-- =============================================
-- INCIDENT LOG
-- =============================================

CREATE TABLE incidents (
  id              TEXT PRIMARY KEY,      -- UUID
  triggered_by    TEXT NOT NULL,         -- Slack user ID
  service_name    TEXT NOT NULL,
  channel_id      TEXT NOT NULL,
  brief_message_ts TEXT,                -- Slack message timestamp
  status          TEXT NOT NULL DEFAULT 'open',  -- "open" | "resolved"
  notified_teams  TEXT,                  -- JSON array of team IDs notified
  created_at      INTEGER NOT NULL,
  resolved_at     INTEGER
);
```

### 4.2 In-Memory / Cache Data Structures

```javascript
// Org Topology Cache (refreshed hourly from DB)
const orgTopology = {
  teams: Map<teamId, TeamObject>,
  members: Map<memberId, MemberObject>,
  repos: Map<repoFullName, RepoObject>,
  repoToTeam: Map<repoFullName, teamId>,
  slackChannelToTeam: Map<channelId, teamId>,
  teamToSlackChannel: Map<teamId, channelId>,
};

// TeamObject
{
  id: string,
  name: string,
  slug: string,
  slackChannelId: string,
  slackChannelName: string,
  leadMemberId: string,
  repos: string[],          // repo full names
  memberIds: string[],
  description: string,
}

// RepoObject
{
  id: string,
  fullName: string,         // "acme-corp/order-service"
  teamId: string,
  apiSurface: ApiEndpoint[],
  dependencies: string[],   // package names
  aiSummary: string,
  language: string,
}

// ApiEndpoint
{
  method: string,
  path: string,
  description: string,
  parameters: Parameter[],
  responseSchema: object,
  filePath: string,
  lineNumber: number,
}
```

### 4.3 Qdrant Vector Collections Schema

```javascript
// Collection: repo_summaries
// One document per repo — the AI-generated summary + metadata
{
  vector: float32[1024],        // Voyage AI embedding of ai_summary
  payload: {
    repo_id: string,
    repo_full_name: string,
    team_id: string,
    team_name: string,
    ai_summary: string,
    language: string,
    api_surface_text: string,   // flattened endpoints for search
    last_updated: number,
  }
}

// Collection: code_chunks
// Chunked code snippets (500-token chunks with 50-token overlap)
{
  vector: float32[1024],
  payload: {
    repo_id: string,
    file_path: string,
    start_line: number,
    end_line: number,
    chunk_text: string,
    language: string,
    team_id: string,
    chunk_type: string,        // "api_route" | "function" | "class" | "config"
  }
}

// Collection: commit_messages
// One document per commit — for expertise scoring
{
  vector: float32[1024],
  payload: {
    commit_sha: string,
    repo_id: string,
    author_id: string,         // GitHub login
    message: string,
    files_changed: string[],
    topics: string[],          // AI-extracted topic tags
    committed_at: number,
  }
}

// Collection: slack_messages
// Sampled Slack messages for topic-expertise mapping
{
  vector: float32[1024],
  payload: {
    message_ts: string,
    channel_id: string,
    user_id: string,
    text: string,
    is_answer: boolean,        // heuristic: reply in thread to question
    topics: string[],          // AI-extracted topic tags
    sent_at: number,
  }
}
```

---

## 5. Core Knowledge Ingestion Pipeline

### 5.1 Bootstrap Sequence (First Run)

```
Phase 1: Org Topology (5-10 min)
  1. Call GitHub API: GET /orgs/{org}/teams — fetch all teams
  2. For each team: GET /orgs/{org}/teams/{team_slug}/members — fetch members
  3. For each team: GET /orgs/{org}/teams/{team_slug}/repos — fetch owned repos
  4. Call Slack API: users.list — fetch all workspace members
  5. Match GitHub logins to Slack user IDs (via email, display name fuzzy match)
  6. Persist everything to SQLite: orgs, teams, members, team_members, repos tables
  7. Build in-memory orgTopology cache

Phase 2: Repo Knowledge Indexing (30-60 min for large orgs)
  For each repo (parallelized, 10 concurrent):
  1. Fetch README.md content (GitHub API)
  2. Fetch package.json / pom.xml / go.mod (dependency detection)
  3. Fetch route files (heuristic: files matching *routes*, *controllers*, *handlers*, *api*)
  4. Fetch schema files (OpenAPI specs, GraphQL schemas, Protobuf files)
  5. Send to Claude for AI analysis (see prompt in §9)
  6. Store ai_summary, api_surface, dependencies in repos table
  7. Generate embeddings for summary → insert into Qdrant repo_summaries collection
  8. Chunk route files → generate embeddings → insert into Qdrant code_chunks collection

Phase 3: Expertise Index (20-30 min)
  For each repo:
  1. Fetch commit history (last 90 days): GET /repos/{owner}/{repo}/commits
  2. For each commit: fetch list of changed files
  3. Tag commits with topic labels (via Claude or keyword rules)
  4. Accumulate per-author commit counts per topic
  5. Store in expertise_scores table
  6. Embed commit messages → insert into Qdrant commit_messages collection

Phase 4: Slack Message Index (10-15 min)
  1. For each team channel: fetch last 500 messages (conversations.history)
  2. Filter out bot messages and join/leave events
  3. Identify answer patterns (messages in threads, messages containing code blocks)
  4. Tag messages with topic labels
  5. Embed messages → insert into Qdrant slack_messages collection
```

### 5.2 Incremental Refresh Schedule

```javascript
// node-cron schedule definitions

// Every hour: refresh Slack member list (people join/leave teams)
cron.schedule('0 * * * *', refreshSlackMembers);

// Every 4 hours: refresh repo metadata (new repos, description changes)
cron.schedule('0 */4 * * *', refreshRepoMetadata);

// Every day at 2am: full expertise index refresh
cron.schedule('0 2 * * *', refreshExpertiseIndex);

// Every Sunday at 3am: full re-ingestion of all repos
cron.schedule('0 3 * * 0', fullRepoReingestion);

// On GitHub webhook push/PR events: targeted single-repo refresh
// (handled in real-time by webhook handler)
```

### 5.3 Repo Analysis Claude Prompt

```
System: You are an expert software architect analyzing a GitHub repository.
Extract structured information from the provided code files.

Return a JSON object with exactly this shape:
{
  "summary": "2-3 sentence plain English description of what this service does",
  "domain": "one of: payments | identity | platform | data | mobile | infra | frontend | ml | other",
  "api_endpoints": [
    {
      "method": "GET|POST|PUT|DELETE|PATCH",
      "path": "/api/v1/...",
      "description": "what this endpoint does",
      "parameters": [{"name": "...", "type": "...", "required": true}],
      "response_shape": "brief description of response object"
    }
  ],
  "external_dependencies": ["service-name-1", "service-name-2"],
  "key_topics": ["kafka", "postgres", "auth", "payments"],
  "tech_stack": ["express", "postgres", "redis"]
}

User: Repository: {repo_full_name}

README:
{readme_content}

Route/Handler files:
{route_files_content}

Package dependencies: {dependencies}
```

### 5.4 Incremental Update on GitHub Webhook

When a `push` or `pull_request.closed (merged)` event arrives:
1. Extract the repo full name from the webhook payload
2. Check which files changed: if any match `routes/`, `controllers/`, `api/`, `*.proto`, `openapi.yaml`, re-run Phase 2 for that single repo
3. If any `.md` files changed, regenerate the `ai_summary` only
4. Emit a `repo:updated` internal event so in-memory cache is invalidated

---

## 6. Feature Implementation Details

### 6.1 Proactive Breaking Change Alerts

#### Trigger Mechanism
- GitHub webhook event: `pull_request` with action `closed` and `merged: true`
- Also: `push` to default branch (direct pushes bypass PRs)
- Webhook endpoint: `POST /webhooks/github`

#### Processing Pipeline

```
Step 1 — Receive webhook
  - Validate HMAC signature (X-Hub-Signature-256 header)
  - Extract: repo, branch, commits, changed files

Step 2 — Check if API surface changed
  - Fetch the diff from GitHub API:
    GET /repos/{owner}/{repo}/compare/{base}...{head}
  - Filter diff to route/handler/schema/spec files only
  - If no API-surface files changed: EXIT (no alert needed)

Step 3 — Extract changed endpoints (Claude)
  Prompt: "Given this git diff, identify any HTTP API endpoints that were
  added, removed, or had their parameters/response schema changed.
  Return: {changed: [{method, path, change_type: 'added'|'removed'|'modified',
  old_signature, new_signature, breaking: true|false}]}"

Step 4 — Find all callers in org
  For each changed endpoint:
  a. Query Qdrant code_chunks collection:
     vector search: "calls endpoint {method} {path}"
     filter: repo_id != changed_repo_id
  b. Also: literal string search in code_chunks for the path string
     (catches cases where vector search misses exact matches)
  c. Deduplicate by repo

Step 5 — Map callers to teams
  For each caller repo: look up team in orgTopology cache
  Group by team

Step 6 — Post Slack alerts
  For each affected team:
  - Post to team's Slack channel (teamToSlackChannel map)
  - Use Block Kit message format (see below)
  - Include: Snooze (1h) and Acknowledge buttons
  - Store message_ts for button handling later

Step 7 — Log to webhook_events and update dependency graph
```

#### Slack Message Format

```javascript
// Breaking Change Alert Block Kit message
{
  blocks: [
    {
      type: "header",
      text: { type: "plain_text", text: "⚠️ API Breaking Change Detected" }
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: "*Team Payments* just merged a change to `acme-corp/payments-service`\nthat modifies an API endpoint your service calls."
      }
    },
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: "*Changed Endpoint:*\n`POST /api/v1/refund`" },
        { type: "mrkdwn", text: "*Change Type:*\n🔴 Breaking — response schema changed" },
        { type: "mrkdwn", text: "*Your Repo:*\n`acme-corp/order-service`" },
        { type: "mrkdwn", text: "*Your File:*\n`src/clients/payments.js:47`" }
      ]
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: "*What changed:*\n`refundId` field renamed to `id`; `amount` type changed from `string` to `number`"
      }
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "View PR" },
          url: "{pr_url}",
          action_id: "view_pr"
        },
        {
          type: "button",
          text: { type: "plain_text", text: "View Your File" },
          url: "{github_file_url}",
          action_id: "view_file"
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Snooze 1h" },
          action_id: "snooze_alert",
          value: "{alert_id}"
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Acknowledge" },
          style: "primary",
          action_id: "ack_alert",
          value: "{alert_id}"
        }
      ]
    }
  ]
}
```

#### Edge Cases
- **No team channel found**: Fall back to DM-ing the repo owner's Slack user
- **Additive-only change** (new optional field added): Send a lower-severity informational message, not an alert
- **Same team owns both repos**: Skip the alert (team is already aware)
- **Caller confidence < 0.7**: Include a "Possible match — verify manually" caveat
- **Rate limiting**: Queue alerts with a 500ms delay between posts to avoid hitting Slack rate limits
- **Webhook replay**: Check `webhook_events` table for duplicate delivery IDs before processing

---

### 6.2 Incident Command Mode

#### Trigger Mechanism
- `app_mention` event where message matches pattern: `incident:` or `incident ` (case-insensitive)
- Regex: `/incident[:\s]+(.+)/i`
- Also triggered by slash command: `/cb-incident <service> <error>`

#### Processing Pipeline

```
Step 1 — Parse incident query
  Extract service name from the message text using Claude:
  "The user said: '{message}'. Extract the service name and error description.
  Return: {service: 'auth service', error: '503', confidence: 0.9}"

Step 2 — Resolve service to team (< 200ms)
  a. Exact match: search repos table for name containing service keyword
  b. Fuzzy match: query Qdrant repo_summaries with semantic search
  c. Return top match with confidence score

Step 3 — Fetch on-call engineer (PagerDuty)
  GET /oncalls?escalation_policy_ids[]=...&schedule_ids[]=...
  Filter by team → return current on-call user name + email
  Match PagerDuty email to members table → get Slack handle

Step 4 — Build dependency graph traversal
  Starting from the resolved service's repo:
  a. Query service_dependencies table: WHERE callee_repo_id = resolved_repo_id
  b. Recursively expand 2 levels deep (direct + transitive)
  c. Deduplicate, map each to owning team
  d. Sort by impact severity (direct dependents first)

Step 5 — Fetch last 3 deployments
  GitHub API: GET /repos/{owner}/{repo}/deployments?per_page=3
  Or: GET /repos/{owner}/{repo}/releases?per_page=3

Step 6 — Lookup runbook
  Qdrant search on repo_summaries + code_chunks for "runbook" keyword
  Also: search Confluence/Notion if integrated (§11)

Step 7 — Generate incident brief (Claude)
  Compile all gathered data → generate structured brief

Step 8 — Post to requesting channel
  Use Block Kit with expandable sections (see format below)

Step 9 — Log incident to incidents table
```

#### Slack Response Format

```
*Incident Brief: auth-service*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🏠 *Owning Team:* Team Identity  |  #team-identity
👤 *On-Call:* @priya-sharma (via PagerDuty)
📦 *Repo:* acme-corp/auth-service  |  branch: main

*Downstream Impact (5 services affected):*
  🔴 order-service (Team Orders) — hard dependency on auth token validation
  🔴 notification-service (Team Platform) — uses user auth context
  🟡 analytics-pipeline (Team Data) — soft dependency, will degrade
  🟡 mobile-bff (Team Mobile) — cached tokens may last 15 min
  🟢 admin-dashboard (Team Ops) — read-only, lower priority

*Last 3 Deployments:*
  • 2h ago — v2.4.1 — @ravi-kumar — "fix: token refresh race condition"
  • 1d ago — v2.4.0 — @priya-sharma — "feat: add OAuth PKCE support"
  • 3d ago — v2.3.9 — @ravi-kumar — "chore: dependency updates"

*Runbook:* [auth-service-runbook] (Confluence link)

[Draft Broadcast Message — click to send to all impacted channels]
```

```javascript
// Block Kit actions row on incident brief
{
  type: "actions",
  elements: [
    { type: "button", text: "Send Broadcast", style: "danger", action_id: "send_incident_broadcast", value: "{incident_id}" },
    { type: "button", text: "Page On-Call", url: "{pagerduty_url}", action_id: "page_oncall" },
    { type: "button", text: "Open Runbook", url: "{runbook_url}", action_id: "open_runbook" },
    { type: "button", text: "Mark Resolved", style: "primary", action_id: "resolve_incident", value: "{incident_id}" }
  ]
}
```

#### Edge Cases
- **Service not found**: Ask for clarification: "I don't recognize 'auth service' — did you mean one of these? [list top 3 matches with buttons]"
- **PagerDuty not configured**: Show team lead instead, note PagerDuty not configured
- **No deployments found**: Note "No recent deployments found in GitHub"
- **Circular dependency**: Break cycle at depth 3, note truncation
- **Multiple services match**: Return confidence scores, let user pick

---

### 6.3 Change Impact Analyzer

#### Trigger Mechanism
- `app_mention` matching: `analyze impact`, `blast radius`, `impact of`, `who uses`
- Claude intent classifier confirms CHANGE_IMPACT intent

#### Processing Pipeline

```
Step 1 — Extract change description (Claude)
  "User said: '{message}'. Extract:
  {change_target: 'UserProfile API response', change_type: 'api_change',
   entities: ['UserProfile', 'API'], confidence: 0.95}"

Step 2 — Find matching API endpoints
  a. Qdrant semantic search on repo_api_endpoints: query = change_target
  b. Also: exact string match in repo_api_endpoints.path
  c. Return top 5 matches with confidence scores, ask user to confirm if ambiguous

Step 3 — Find all callers
  For each matched endpoint:
  a. Query service_dependencies: WHERE endpoint_id = matched_endpoint_id
  b. Qdrant code_chunks search: semantic search for endpoint path/method
  c. GitHub code search (if GitHub token has search:code scope):
     GET /search/code?q={endpoint_path}+in:file+org:{org}
  d. Merge results, deduplicate by (repo, file, line)

Step 4 — Resolve GitHub file links
  For each (repo, file, line): build GitHub URL:
  https://github.com/{full_name}/blob/{default_branch}/{file_path}#L{line}

Step 5 — Map to teams
  For each caller repo: look up team in orgTopology
  Classify: direct_consumer vs transitive_dependent

Step 6 — Score impact severity
  direct_consumer + breaking_change = CRITICAL
  direct_consumer + additive_change = MEDIUM
  transitive_dependent = LOW

Step 7 — Generate heads-up message templates (Claude)
  One message template per affected team, personalized:
  "Hi @{lead}, Team {source} is about to change {endpoint}. Your {file}
  at line {line} calls this endpoint..."

Step 8 — Post impact report with action buttons
```

#### Slack Response Format

```
*Change Impact Report: UserProfile API*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📍 *Changing:* `GET /api/v1/user/profile` in `acme-corp/identity-service`

*4 services consume this endpoint:*

🔴 *CRITICAL — order-service* (Team Orders | @mike)
   `src/services/userClient.js:134` — direct HTTP call
   [View File ↗]

🔴 *CRITICAL — notification-service* (Team Platform | @sarah)
   `lib/enrichment/user.go:89` — direct HTTP call
   [View File ↗]

🟡 *MEDIUM — analytics-pipeline* (Team Data | @carlos)
   `jobs/user_enrich.py:201` — called via internal SDK
   [View File ↗]

🟡 *MEDIUM — mobile-bff* (Team Mobile | @jen)
   `resolvers/user.ts:67` — GraphQL resolver wraps this
   [View File ↗]

[Send Heads-Up to All Teams] [Copy Impact Report]
```

#### Edge Cases
- **No callers found**: Report "No callers detected — either this is unused or callers are in private repos"
- **GitHub code search rate limit**: Fall back to Qdrant-only results, note possible incomplete scan
- **Ambiguous change target**: Return 3 candidate endpoints with confidence scores as buttons
- **Change target is a database schema**: Also scan for ORM models, migration files referencing the table

---

### 6.4 Expertise Finder

#### Trigger Mechanism
- `app_mention` matching: `who knows`, `who is the expert`, `who wrote`, `best person for`, `who can help with`
- Claude intent classifier confirms EXPERTISE_FINDER intent

#### Processing Pipeline

```
Step 1 — Extract topic (Claude)
  "User said: '{message}'. Extract the technical topic or skill they are
  asking about. Return: {topic: 'Kafka consumer groups', normalized_topic: 'kafka',
  subtopic: 'consumer groups', scope: 'org'|'team'}"

Step 2 — Query commit-based expertise
  a. Qdrant commit_messages search: semantic search for topic, filter by org
  b. Aggregate by author_id, count matching commits (weighted by recency)
  c. For top authors: fetch exact commit counts from expertise_scores table

Step 3 — Query PR review expertise
  GitHub GraphQL: fetch PRs in last 6 months where:
  - PR title/body mentions topic keywords
  - Reviewer was assigned
  Aggregate by reviewer, count reviews

Step 4 — Query Slack message expertise
  Qdrant slack_messages search: semantic search for topic
  Filter: is_answer = true (replies in threads)
  Aggregate by user_id, count helpful messages

Step 5 — Score and rank
  total_score = (commit_score * 0.5) + (review_score * 0.3) + (slack_score * 0.2)
  Return top 3 engineers with breakdown

Step 6 — Resolve GitHub logins to Slack handles
  Look up in members table: github_login → slack_user_id

Step 7 — Generate rationale (Claude haiku — fast model)
  "Write a one-sentence rationale for why @{name} is the expert on {topic}
  based on: {commit_count} commits, {review_count} PR reviews, {slack_score} helpful answers"

Step 8 — Post ranked expert list
```

#### Slack Response Format

```
*Expertise: Kafka Consumer Groups*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

🥇 *@ravi-kumar* (Team Platform)
   47 commits to Kafka consumer config across 3 repos
   12 PR reviews on Kafka-related changes in last 6 months
   Most active answerer of Kafka questions in #infra-help
   → "Core maintainer of the consumer group lag monitoring library"

🥈 *@priya-sharma* (Team Platform)
   31 commits | 8 PR reviews | 4 Slack answers
   → "Authored the Kafka consumer retry framework in shared-libs"

🥉 *@carlos-mendez* (Team Data)
   18 commits | 3 PR reviews
   → "Kafka expert for the analytics pipeline consumers"

[DM @ravi-kumar] [Ask in #team-platform]
```

#### Edge Cases
- **No expertise data for topic**: Fall back to semantic search on repo summaries for team domain match
- **Topic too broad** ("backend"): Ask for a more specific topic with suggestions
- **Expert has left the org**: Filter out members with `status = 'inactive'`; note if best match is a former member

---

### 6.5 RFC & Design Doc Routing

#### Trigger Mechanism
- `app_mention` where message contains a URL AND matches: `review this`, `RFC`, `design doc`, `stakeholders for`, `who should review`
- Also: monitoring for messages containing Google Docs / Notion / Confluence URLs in channels where bot is a member

#### Processing Pipeline

```
Step 1 — Extract document URL from message
  Regex match for: docs.google.com, notion.so, {org}.atlassian.net/wiki

Step 2 — Fetch document content
  Google Docs: Use Google Docs API with service account auth
    GET /v1/documents/{documentId}
    Extract all paragraph text from document body
  Notion: Use Notion API
    GET /v1/pages/{pageId} + /v1/blocks/{blockId}/children
    Recursively fetch all text blocks
  Confluence: REST API
    GET /wiki/rest/api/content/{pageId}?expand=body.view

Step 3 — Entity extraction (Claude)
  System: "You are extracting technical entities from an engineering RFC/design doc."
  User: "{document_text}"
  Extract: {
    services_mentioned: ["auth-service", "event-bus", "user-profile"],
    teams_implicated: ["Team Identity", "Team Platform"],
    technical_topics: ["real-time", "notifications", "user data", "privacy"],
    reviewer_hints: ["security review needed", "data team should sign off"],
    missing_stakeholder_hints: ["involves user PII", "uses shared event bus"]
  }

Step 4 — Map entities to org topology
  For each service_mentioned: lookup in repos table by name similarity
  For each team found: get team lead + Slack handle

Step 5 — Detect missing stakeholders
  Rules engine + Claude reasoning:
  - "user data" or "PII" → flag Security team
  - "database schema change" → flag DBA/Platform team
  - "public API change" → flag Developer Experience team
  - "mobile" or "iOS" or "Android" → flag Mobile team
  - services mentioned but team not in reviewer list → flag as missing

Step 6 — Generate stakeholder list + review request messages (Claude)
  One personalized review request per stakeholder team

Step 7 — Post RFC routing report with one-click send buttons
```

#### Slack Response Format

```
*RFC Stakeholder Analysis: Real-Time Notification System*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📄 *Doc:* [Real-Time Notification System RFC] (Google Docs link)

*Required Reviewers (3 teams):*

✅ *Team Platform* — owns event-bus and shared-libs
   Contact: @sarah (lead) | #team-platform
   Why: RFC depends on event bus architecture and push infrastructure

✅ *Team Identity* — owns user-profile service
   Contact: @priya (lead) | #team-identity
   Why: Notification delivery requires user contact preferences

✅ *Team Mobile* — owns iOS/Android push infrastructure
   Contact: @jen (lead) | #team-mobile
   Why: Real-time notifications require APNs/FCM integration

⚠️  *MISSING: Team Security* — not listed but RFC involves user data
    Contact: @alex (lead) | #team-security
    Why: RFC stores notification preferences in user profile (PII)

[Send Review Request to All] [Send to Team Platform] [Send to Team Identity]
[Send to Team Mobile] [Flag Security Review]
```

#### Edge Cases
- **Document access denied**: Return error with instructions to share with bot's service account
- **Document not found**: Return URL parse failure with suggestion to paste document text directly
- **Very long document** (> 100k tokens): Chunk into sections, process first 50k tokens (summary + first sections usually contain all entities)
- **RFC mentions generic terms** ("database", "API"): Use org-specific knowledge to disambiguate

---

### 6.6 Project Kickoff Assistant

#### Trigger Mechanism
- `app_mention` matching: `I'm building`, `we're building`, `planning to build`, `new project`, `kickoff`
- Claude intent classifier confirms KICKOFF_ASSISTANT intent

#### Processing Pipeline

```
Step 1 — Extract project description (Claude)
  "User said: '{message}'. Extract:
  {
    project_name: 'Real-time notification system',
    systems_mentioned: ['payments', 'user profiles', 'event bus'],
    goals: ['real-time delivery', 'push notifications'],
    scale_hints: ['high volume', 'latency-sensitive']
  }"

Step 2 — Map systems to owning teams
  For each system_mentioned: semantic search on repo_summaries
  Return: (system → team, repo, lead, slack_channel)

Step 3 — Detect reusable services (Qdrant semantic search)
  Query: "{project description} existing implementation OR service OR library"
  Filter: collection=repo_summaries
  Return repos with high semantic similarity
  Apply Claude reuse assessment: "Does {repo} already solve part of what the user plans to build?"

Step 4 — Detect conflicts (if Jira integrated)
  Search Jira for open epics with overlapping keywords
  Search GitHub for open PRs with overlapping scope (title/description match)
  Return potential conflicts with links

Step 5 — Generate stakeholder map
  Combine teams from: systems_mentioned + reusable_service owners + infra teams
  Remove duplicates, rank by relevance

Step 6 — Generate kickoff artifacts (Claude)
  a. Per-team kickoff message (Slack-formatted, personalized)
  b. Suggested meeting agenda (3-5 bullet points)
  c. Open questions list based on dependency map

Step 7 — Post kickoff report with send buttons
```

#### Slack Response Format

```
*Project Kickoff: Real-Time Notification System*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

*Teams to Coordinate (3):*
  📦 *Team Payments* — for payment event triggers
  👤 *Team Identity* — for user notification preferences
  🔧 *Team Platform* — for event bus and push infrastructure

*Existing Services to Reuse (don't rebuild):*
  ♻️  `acme-corp/notification-service` (Team Mobile)
      "Handles iOS/Android push. Consider extending rather than building new."
      [View Repo ↗]

  ♻️  `acme-corp/event-consumer-sdk` (Team Platform)
      "Shared library for Kafka consumer patterns. Use this."
      [View Repo ↗]

*Potential Conflicts:*
  ⚠️  Jira Epic PLAT-234: "Event Bus v2 Migration" (Team Platform — in progress)
      "Your event bus integration plans may conflict with this migration."
      [View Epic ↗]

*Suggested Kickoff Agenda:*
  1. Align on event schema with Team Platform (30 min)
  2. Review existing notification-service with Team Mobile (30 min)
  3. Define user preference data model with Team Identity (20 min)
  4. Agree on rollout plan given PLAT-234 migration timeline (15 min)

[Send Kickoff to Team Payments] [Send to Team Identity] [Send to Team Platform]
[Copy Full Report]
```

#### Edge Cases
- **No matching systems found**: Ask clarifying questions about what the project touches
- **All reusable services are deprecated**: Note with deprecation warning, still mention them
- **No Jira configured**: Skip conflict detection, note it in response
- **Very broad description** ("I'm building a microservice"): Return the team topology overview instead

---

## 7. Slack Integration Layer

### 7.1 Transport: Socket Mode

ContextBridge uses **Socket Mode** rather than the Events API over HTTP. This means:
- No public HTTPS URL required (critical for hackathon development)
- Persistent WebSocket connection managed by `@slack/bolt`
- App-level token (`xapp-...`) required in addition to bot token (`xoxb-...`)
- Reconnect logic handled automatically by the Bolt SDK

### 7.2 App Initialization

```javascript
// src/slack/app.js
const { App } = require('@slack/bolt');

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,         // xoxb-...
  appToken: process.env.SLACK_APP_TOKEN,       // xapp-... (Socket Mode)
  socketMode: true,
  logLevel: process.env.LOG_LEVEL || 'info',
});

// Register all event handlers
require('./handlers/mention')(app);
require('./handlers/actions')(app);
require('./handlers/commands')(app);

module.exports = app;
```

### 7.3 @mention Handler

```javascript
// src/slack/handlers/mention.js
module.exports = function registerMentionHandler(app) {
  app.event('app_mention', async ({ event, client, say }) => {
    const { text, channel, user, thread_ts, ts } = event;

    // Strip the bot mention from text: "<@U123BOT> incident: auth service 503"
    const cleanText = text.replace(/<@[A-Z0-9]+>/g, '').trim();

    // Post "thinking" indicator immediately (under 3s SLA)
    const thinkingMsg = await client.chat.postMessage({
      channel,
      thread_ts: thread_ts || ts,
      text: '_Analyzing..._',
    });

    try {
      // Classify intent
      const intent = await intentClassifier.classify(cleanText, { channel, user });

      // Dispatch to feature handler
      const response = await featureDispatcher.dispatch(intent, {
        text: cleanText,
        channel,
        user,
        thread_ts: thread_ts || ts,
      });

      // Delete "thinking" message, post real response
      await client.chat.delete({ channel, ts: thinkingMsg.ts });
      await client.chat.postMessage({
        channel,
        thread_ts: thread_ts || ts,
        blocks: response.blocks,
        text: response.fallbackText,  // for notifications/accessibility
      });
    } catch (error) {
      logger.error({ error, text, channel }, 'Feature dispatch failed');
      await client.chat.update({
        channel,
        ts: thinkingMsg.ts,
        text: `Sorry, I ran into an error: ${error.message}. Please try again.`,
      });
    }
  });
};
```

### 7.4 Button Action Handler

```javascript
// src/slack/handlers/actions.js
module.exports = function registerActionHandlers(app) {

  // Acknowledge alert
  app.action('ack_alert', async ({ action, ack, client, body }) => {
    await ack();
    const alertId = action.value;
    await alertService.acknowledge(alertId, body.user.id);
    await client.chat.update({
      channel: body.channel.id,
      ts: body.message.ts,
      blocks: buildAcknowledgedBlock(body.message.blocks, body.user.id),
    });
  });

  // Snooze alert 1 hour
  app.action('snooze_alert', async ({ action, ack, client, body }) => {
    await ack();
    const alertId = action.value;
    await alertService.snooze(alertId, 3600);  // 1 hour in seconds
    await client.chat.update({
      channel: body.channel.id,
      ts: body.message.ts,
      text: `Alert snoozed for 1 hour by <@${body.user.id}>`,
    });
  });

  // Send incident broadcast
  app.action('send_incident_broadcast', async ({ action, ack, client, body }) => {
    await ack();
    const incidentId = action.value;
    await incidentService.sendBroadcast(incidentId, client);
  });

  // Send kickoff message to specific team
  app.action(/^send_kickoff_(.+)$/, async ({ action, ack, client, body }) => {
    await ack();
    const teamId = action.action_id.replace('send_kickoff_', '');
    await kickoffService.sendToTeam(teamId, JSON.parse(action.value), client);
  });
};
```

### 7.5 Required Slack OAuth Scopes

```
Bot Token Scopes (xoxb):
  app_mentions:read     — receive @mention events
  channels:history      — read public channel messages (for Slack message indexing)
  channels:join         — join channels to post alerts
  channels:read         — list channels and get channel info
  chat:write            — post messages
  chat:write.customize  — post with custom username/icon
  im:write              — open DMs (for escalation)
  users:read            — list workspace members
  users:read.email      — match GitHub emails to Slack users
  groups:history        — read private channel messages (optional, for team channels)
  groups:read           — list private channels (optional)

App-Level Token Scopes (xapp — Socket Mode):
  connections:write     — required for Socket Mode WebSocket connection
```

---

## 8. GitHub Integration Layer

### 8.1 Webhook Setup

```javascript
// src/github/webhookServer.js
const { Webhooks } = require('@octokit/webhooks');

const webhooks = new Webhooks({
  secret: process.env.GITHUB_WEBHOOK_SECRET,
});

// Express route
app.post('/webhooks/github', async (req, res) => {
  const signature = req.headers['x-hub-signature-256'];
  const body = req.rawBody;  // must use raw body for HMAC verification

  if (!await webhooks.verify(body, signature)) {
    return res.status(401).send('Invalid signature');
  }

  res.status(200).send('OK');  // Respond immediately — GitHub requires < 10s

  // Process async
  const event = req.headers['x-github-event'];
  const deliveryId = req.headers['x-github-delivery'];
  await webhookQueue.add({ event, payload: req.body, deliveryId });
});
```

### 8.2 Webhook Events to Handle

| Event | Action Filter | Handler |
|---|---|---|
| `push` | branch = default_branch | `handleRepoPush` — trigger repo re-analysis |
| `pull_request` | action = `closed`, merged = true | `handlePRMerged` — breaking change detection |
| `pull_request` | action = `opened` or `synchronize` | `handlePROpened` — optional: proactive impact check |
| `member` | action = `added` or `removed` | `handleMemberChange` — update team roster |
| `repository` | action = `created` or `deleted` | `handleRepoChange` — add/remove from knowledge base |
| `team` | action = `added_to_repository` | `handleTeamRepoChange` — update team ownership |

### 8.3 GitHub API Calls Reference

```javascript
// src/github/client.js
const { Octokit } = require('@octokit/rest');
const { graphql } = require('@octokit/graphql');

const octokit = new Octokit({
  auth: process.env.GITHUB_TOKEN,
  throttle: {
    onRateLimit: (retryAfter, options) => {
      logger.warn(`Rate limited. Retrying after ${retryAfter}s`);
      return options.request.retryCount < 2;
    },
    onSecondaryRateLimit: (retryAfter, options) => {
      logger.warn(`Secondary rate limit hit`);
      return false;
    },
  },
});

// Key API calls used by each feature:

// Ingestion: list org repos
await octokit.paginate(octokit.repos.listForOrg, { org, per_page: 100 });

// Ingestion: fetch file content
await octokit.repos.getContent({ owner, repo, path: 'README.md' });

// Breaking change: get PR diff
await octokit.repos.compareCommitsWithBasehead({ owner, repo, basehead: `${base}...${head}` });

// Expertise: get commit history for repo
await octokit.paginate(octokit.repos.listCommits, { owner, repo, since, per_page: 100 });

// Expertise: get commits by a specific author
await octokit.paginate(octokit.repos.listCommits, { owner, repo, author: githubLogin });

// Incident: get recent deployments
await octokit.repos.listDeployments({ owner, repo, per_page: 3 });

// Code search for callers
await octokit.search.code({ q: `${endpointPath}+in:file+org:${org}`, per_page: 30 });
```

### 8.4 GitHub GraphQL — Expertise PR Review Query

```graphql
query ExpertisePRReviews($org: String!, $topic: String!) {
  search(query: "org:$org is:pr $topic reviewed-by:@me", type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        title
        url
        reviewRequests(first: 5) {
          nodes {
            requestedReviewer {
              ... on User { login }
            }
          }
        }
        reviews(first: 10) {
          nodes {
            author { login }
            submittedAt
            state
          }
        }
      }
    }
  }
}
```

### 8.5 Required GitHub Token Scopes

```
Fine-grained personal access token (or GitHub App installation token):
  Contents: read               — fetch file contents, README
  Metadata: read               — list repos, branches
  Pull requests: read          — read PR diffs and reviews
  Members: read                — list org members and teams
  Deployments: read            — list deployments
  Webhooks: admin (for setup)  — register webhooks programmatically

For code search:
  (GitHub App or classic PAT with repo scope for search:code)
```

---

## 9. AI/LLM Integration

### 9.1 Anthropic SDK Setup

```javascript
// src/ai/claude.js
const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
  maxRetries: 2,
  timeout: 30_000,
});

// Model constants
const MODELS = {
  SONNET: 'claude-sonnet-4-5',    // complex reasoning, impact analysis, RFC routing
  HAIKU:  'claude-haiku-4-5',     // fast tasks: intent classification, rationale generation
};
```

### 9.2 Intent Classification

```javascript
// src/ai/intentClassifier.js
async function classify(text, context) {
  const response = await client.messages.create({
    model: MODELS.HAIKU,
    max_tokens: 256,
    system: `You classify user messages to an engineering assistant bot.
Return JSON only: {"intent": "<INTENT>", "confidence": 0.0-1.0, "slots": {}}

Valid intents:
- BREAKING_CHANGE_ALERT (user asking about API changes impacting them)
- INCIDENT_COMMAND (user reporting an incident or service outage)
- CHANGE_IMPACT (user asking about impact of a change before shipping)
- EXPERTISE_FINDER (user asking who knows a topic or who to contact)
- RFC_ROUTING (user sharing a design doc and asking who should review it)
- KICKOFF_ASSISTANT (user describing a new project they're starting)
- ORG_TOPOLOGY_QUERY (user asking who owns a service or team membership)
- UNKNOWN (none of the above)`,
    messages: [{ role: 'user', content: text }],
  });

  return JSON.parse(response.content[0].text);
}
```

### 9.3 Context Window Strategy

| Task | Model | Max Tokens In | Max Tokens Out |
|---|---|---|---|
| Intent classification | Haiku | 500 | 256 |
| Entity extraction from message | Haiku | 1000 | 512 |
| Repo analysis (README + routes) | Sonnet | 80,000 | 2,048 |
| RFC document analysis | Sonnet | 100,000 | 4,096 |
| Incident brief generation | Sonnet | 8,000 | 1,024 |
| Impact report generation | Sonnet | 16,000 | 2,048 |
| Expert rationale (×3) | Haiku | 2,000 | 256 |
| Kickoff artifact generation | Sonnet | 12,000 | 2,048 |

For very long documents (RFC > 100k tokens), chunk into 80k token windows and summarize each chunk first, then synthesize.

### 9.4 Prompt Templates

All prompts are stored as versioned templates in `src/ai/prompts/`:

```javascript
// src/ai/prompts/repoAnalysis.js
module.exports = {
  system: `You are an expert software architect analyzing a GitHub repository...`,
  user: (data) => `Repository: ${data.fullName}\n\nREADME:\n${data.readme}\n\nRoutes:\n${data.routes}\n\nDependencies:\n${data.deps}`,
};

// src/ai/prompts/incidentBrief.js
// src/ai/prompts/impactReport.js
// src/ai/prompts/entityExtraction.js
// src/ai/prompts/expertRationale.js
// src/ai/prompts/kickoffArtifacts.js
```

### 9.5 Voyage AI Embeddings

```javascript
// src/ai/embeddings.js
const axios = require('axios');

const VOYAGE_API_URL = 'https://api.voyageai.com/v1/embeddings';
const VOYAGE_MODEL = 'voyage-code-2';  // 1024 dimensions, optimized for code
const BATCH_SIZE = 128;                 // Voyage API batch limit

async function embed(texts) {
  const batches = chunk(texts, BATCH_SIZE);
  const embeddings = [];

  for (const batch of batches) {
    const response = await axios.post(VOYAGE_API_URL, {
      model: VOYAGE_MODEL,
      input: batch,
    }, {
      headers: { Authorization: `Bearer ${process.env.VOYAGE_API_KEY}` },
    });
    embeddings.push(...response.data.data.map(d => d.embedding));
  }

  return embeddings;
}

// Fallback: use sentence-transformers via a local Python sidecar if Voyage is unavailable
// The sidecar exposes POST /embed {texts: []} → {embeddings: [[]]}
```

### 9.6 Qdrant Vector Search

```javascript
// src/knowledge/vectorSearch.js
const { QdrantClient } = require('@qdrant/js-client-rest');

const qdrant = new QdrantClient({ url: process.env.QDRANT_URL || 'http://localhost:6333' });

async function searchRepoSummaries(query, { teamId, limit = 10 }) {
  const queryEmbedding = await embed([query]);

  return qdrant.search('repo_summaries', {
    vector: queryEmbedding[0],
    limit,
    filter: teamId ? {
      must: [{ key: 'team_id', match: { value: teamId } }]
    } : undefined,
    with_payload: true,
    score_threshold: 0.65,  // minimum cosine similarity
  });
}

async function searchCodeChunks(query, { repoId, chunkType, limit = 20 }) {
  const queryEmbedding = await embed([query]);
  const filters = [];
  if (repoId) filters.push({ key: 'repo_id', match: { value: repoId } });
  if (chunkType) filters.push({ key: 'chunk_type', match: { value: chunkType } });

  return qdrant.search('code_chunks', {
    vector: queryEmbedding[0],
    limit,
    filter: filters.length ? { must: filters } : undefined,
    with_payload: true,
    score_threshold: 0.60,
  });
}
```

---

## 10. Knowledge Base Architecture

### 10.1 Repo Chunking Strategy

Route/handler files are chunked for embedding using a code-aware strategy:

```javascript
// src/knowledge/chunker.js
function chunkCodeFile(content, filePath, language) {
  const chunks = [];

  if (language === 'javascript' || language === 'typescript') {
    // Split on function/class/route declarations
    // Pattern: express routes (app.get/post/put/delete), function declarations
    const routePattern = /(app|router)\.(get|post|put|delete|patch|use)\s*\(/g;
    // ... AST-aware splitting using @babel/parser for JS/TS
  } else {
    // Fallback: fixed-size chunks (500 tokens, 50-token overlap)
    const tokenChunks = slidingWindow(content, 500, 50);
    chunks.push(...tokenChunks);
  }

  return chunks.map((text, i) => ({
    text,
    filePath,
    chunkIndex: i,
    language,
    chunkType: detectChunkType(text),  // "api_route" | "function" | "class" | "config"
  }));
}
```

### 10.2 Knowledge Freshness

| Data Type | Staleness Tolerance | Refresh Trigger |
|---|---|---|
| Team membership | 1 hour | Slack `team_member_joined` event or hourly cron |
| Repo API surface | 4 hours | GitHub `push` webhook or 4-hour cron |
| AI-generated repo summary | 24 hours | README or route file change |
| Commit-based expertise | 1 week | Daily 2am cron |
| Slack message index | 1 day | Daily cron (last 24h messages) |
| Vector embeddings | Same as source data | Re-embedded whenever source changes |

### 10.3 Qdrant Collection Setup

```javascript
// src/knowledge/setupQdrant.js
async function createCollections() {
  const VECTOR_SIZE = 1024;  // Voyage AI voyage-code-2 output dimension

  for (const name of ['repo_summaries', 'code_chunks', 'commit_messages', 'slack_messages']) {
    await qdrant.createCollection(name, {
      vectors: {
        size: VECTOR_SIZE,
        distance: 'Cosine',
      },
      optimizers_config: {
        default_segment_number: 2,
        indexing_threshold: 10000,
      },
      hnsw_config: {
        m: 16,
        ef_construct: 100,
      },
    });
  }

  // Create payload indexes for filter performance
  await qdrant.createPayloadIndex('code_chunks', { field_name: 'team_id', field_schema: 'keyword' });
  await qdrant.createPayloadIndex('code_chunks', { field_name: 'repo_id', field_schema: 'keyword' });
  await qdrant.createPayloadIndex('code_chunks', { field_name: 'chunk_type', field_schema: 'keyword' });
  await qdrant.createPayloadIndex('commit_messages', { field_name: 'author_id', field_schema: 'keyword' });
  await qdrant.createPayloadIndex('slack_messages', { field_name: 'user_id', field_schema: 'keyword' });
  await qdrant.createPayloadIndex('slack_messages', { field_name: 'is_answer', field_schema: 'bool' });
}
```

---

## 11. API & Service Integrations

### 11.1 PagerDuty Integration

```javascript
// src/integrations/pagerduty.js
const BASE_URL = 'https://api.pagerduty.com';

async function getCurrentOnCall(serviceId) {
  // 1. Resolve service to escalation policy
  const service = await get(`/services/${serviceId}`, { include: ['escalation_policies'] });
  const policyId = service.escalation_policies[0]?.id;
  if (!policyId) return null;

  // 2. Get current on-call for that policy
  const oncalls = await get('/oncalls', {
    escalation_policy_ids: [policyId],
    include: ['users'],
  });

  return oncalls.oncalls[0]?.user || null;
}

async function get(path, params = {}) {
  const response = await axios.get(`${BASE_URL}${path}`, {
    headers: {
      Authorization: `Token token=${process.env.PAGERDUTY_API_KEY}`,
      Accept: 'application/vnd.pagerduty+json;version=2',
    },
    params,
  });
  return response.data;
}

// Map PagerDuty user email to Slack user
function resolveToSlack(pdUser, membersByEmail) {
  return membersByEmail.get(pdUser.email) || null;
}
```

### 11.2 Google Docs Integration

```javascript
// src/integrations/googleDocs.js
const { google } = require('googleapis');

// Use a service account for read-only access to shared docs
const auth = new google.auth.GoogleAuth({
  keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH,
  scopes: ['https://www.googleapis.com/auth/documents.readonly'],
});

async function fetchDocContent(docUrl) {
  const docId = extractDocId(docUrl);  // regex: /\/d\/([a-zA-Z0-9-_]+)/
  const docs = google.docs({ version: 'v1', auth });

  const doc = await docs.documents.get({ documentId: docId });
  return extractText(doc.data.body.content);
}

function extractText(content) {
  let text = '';
  for (const element of content) {
    if (element.paragraph) {
      for (const el of element.paragraph.elements || []) {
        text += el.textRun?.content || '';
      }
    }
  }
  return text;
}
```

### 11.3 Notion Integration

```javascript
// src/integrations/notion.js
const { Client } = require('@notionhq/client');
const notion = new Client({ auth: process.env.NOTION_API_KEY });

async function fetchPageContent(notionUrl) {
  const pageId = extractPageId(notionUrl);
  const blocks = await notion.blocks.children.list({ block_id: pageId });

  return blocks.results
    .filter(b => b.type === 'paragraph' || b.type === 'heading_1' || b.type === 'heading_2' || b.type === 'bulleted_list_item')
    .map(b => b[b.type].rich_text.map(rt => rt.plain_text).join(''))
    .join('\n');
}
```

### 11.4 Confluence Integration (Optional)

```javascript
// src/integrations/confluence.js
async function fetchPageContent(confluenceUrl) {
  const pageId = extractPageId(confluenceUrl);
  const response = await axios.get(
    `${process.env.CONFLUENCE_BASE_URL}/wiki/rest/api/content/${pageId}?expand=body.view`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from(`${process.env.CONFLUENCE_USER}:${process.env.CONFLUENCE_API_TOKEN}`).toString('base64')}`,
      },
    }
  );
  // Strip HTML tags from body.view.value
  return response.data.body.view.value.replace(/<[^>]+>/g, ' ');
}
```

---

## 12. Security & Auth

### 12.1 Secret Management

All secrets are stored in environment variables loaded from `.env` (development) or injected by the deployment environment (production). **Never committed to git.**

```bash
# .env (gitignored)
SLACK_BOT_TOKEN=xoxb-...          # Slack bot token
SLACK_APP_TOKEN=xapp-...          # Slack app-level token (Socket Mode)
SLACK_SIGNING_SECRET=...          # For verifying Slack request signatures (if using HTTP mode)
SLACK_TEAM_ID=T0BDN3DR4HL

GITHUB_TOKEN=ghp_...              # Fine-grained PAT for GitHub API
GITHUB_WEBHOOK_SECRET=...         # HMAC secret for webhook validation
GITHUB_ORG=acme-corp              # Target org to analyze

ANTHROPIC_API_KEY=sk-ant-...      # Claude API key
VOYAGE_API_KEY=...                # Voyage AI embeddings key

PAGERDUTY_API_KEY=...             # PagerDuty REST API key

GOOGLE_SERVICE_ACCOUNT_KEY_PATH=./config/google-sa.json
NOTION_API_KEY=secret_...

QDRANT_URL=http://localhost:6333
DATABASE_PATH=./data/contextbridge.db

LOG_LEVEL=info
NODE_ENV=production
PORT=3000
```

### 12.2 Webhook Signature Verification

```javascript
// All inbound webhooks are verified before processing
// GitHub: HMAC SHA-256 of raw body using GITHUB_WEBHOOK_SECRET
// Slack: Uses Bolt SDK built-in signature verification
```

### 12.3 Rate Limit Handling

| Service | Rate Limit | Mitigation |
|---|---|---|
| GitHub REST | 5,000 req/hr | node-cache TTL (5 min for most calls); paginate carefully; use conditional requests (ETags) |
| GitHub Search | 30 req/min | Separate queue with 2s delay between search calls |
| Claude API | Tier-dependent | Exponential backoff; Haiku for high-frequency tasks |
| Slack Web API | 1 req/sec (Tier 1) | Queue all outbound messages; 500ms minimum delay |
| PagerDuty | 900 req/min | Cache on-call schedule for 5 minutes |
| Voyage AI | Rate limit by plan | Batch requests (up to 128 texts per call) |

### 12.4 Data Privacy

- Slack message content is only used for expertise scoring (anonymous pattern matching)
- No message content is stored long-term — only topic tags and author IDs
- Messages older than 90 days are dropped from the index
- PII (emails, personal details) stored in SQLite is not sent to external APIs other than Claude for matching purposes
- Google Docs content is fetched on-demand and not persisted — only extracted entities are stored

---

## 13. Deployment Architecture

### 13.1 Docker Compose (Hackathon / Local Dev)

```yaml
# docker-compose.yml
version: '3.8'

services:
  contextbridge:
    build: .
    environment:
      - NODE_ENV=production
    env_file:
      - .env
    volumes:
      - ./data:/app/data          # SQLite database persistence
      - ./config:/app/config      # Google service account key
    depends_on:
      - qdrant
    restart: unless-stopped

  qdrant:
    image: qdrant/qdrant:v1.9.0
    ports:
      - "6333:6333"
    volumes:
      - qdrant_data:/qdrant/storage
    restart: unless-stopped

volumes:
  qdrant_data:
```

### 13.2 Dockerfile

```dockerfile
FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY src/ ./src/
COPY config/ ./config/

# Create data directory for SQLite
RUN mkdir -p /app/data

EXPOSE 3000

CMD ["node", "src/index.js"]
```

### 13.3 Production Cloud Architecture (Post-Hackathon)

```
                    ┌──────────────────────────────────────┐
                    │            AWS / GCP / Azure          │
                    │                                       │
Slack ──WebSocket──▶│  ECS Fargate / Cloud Run container   │
GitHub ─Webhook───▶│  (contextbridge Node.js app)          │
                    │                                       │
                    │  ┌─────────┐    ┌──────────────────┐ │
                    │  │  Redis  │    │  PostgreSQL RDS / │ │
                    │  │ (cache) │    │  Cloud SQL        │ │
                    │  └─────────┘    └──────────────────┘ │
                    │                                       │
                    │  ┌───────────────────────────────┐   │
                    │  │  Qdrant Cloud / self-hosted    │   │
                    │  │  on dedicated instance        │   │
                    │  └───────────────────────────────┘   │
                    └──────────────────────────────────────┘
```

---

## 14. Development Phases / Build Order

### Phase 1 — Foundation (Days 1-2): Bot Skeleton + Org Topology

**Goal**: Bot is alive in Slack, knows the org structure, responds to @mentions with basic info.

Build order:
1. `src/index.js` — app entry point
2. `src/slack/app.js` — Bolt app initialization with Socket Mode
3. `src/db/schema.sql` + `src/db/connection.js` — SQLite setup
4. `src/ingestion/githubIngester.js` — fetch teams, members, repos from GitHub API
5. `src/ingestion/slackMatcher.js` — match GitHub logins to Slack user IDs
6. `src/cache/orgTopology.js` — in-memory topology cache
7. `src/slack/handlers/mention.js` — basic @mention handler with "thinking" message
8. `src/ai/intentClassifier.js` — Claude Haiku intent classification
9. Simple org topology query handler: "who owns X service?" answerable from SQLite alone

**Milestone**: `@contextbridge who owns the auth service?` → correct team + Slack channel

---

### Phase 2 — Knowledge Base (Days 2-3): Repo Ingestion + Vector Search

**Goal**: Bot has semantic understanding of all repos; semantic search works.

Build order:
1. `src/ai/claude.js` — Anthropic SDK wrapper with retry logic
2. `src/ai/embeddings.js` — Voyage AI embedding client
3. `src/knowledge/setupQdrant.js` — create Qdrant collections
4. `src/ingestion/repoAnalyzer.js` — fetch README/routes, call Claude, store results
5. `src/knowledge/chunker.js` — code chunking for route files
6. `src/knowledge/vectorSearch.js` — Qdrant search wrapper
7. `src/ingestion/scheduler.js` — cron-based refresh jobs

**Milestone**: `@contextbridge what does the payments service do?` → accurate AI summary

---

### Phase 3 — Core Features (Days 3-5): Features 2, 3, 4 (highest hackathon impact)

Build in this order (simplest to most complex):

**Feature 2 (Incident Command) — Day 3**
1. `src/features/incident/incidentService.js`
2. `src/integrations/pagerduty.js`
3. `src/features/incident/blocks.js` — Block Kit message builder
4. Register action handlers for incident buttons

**Milestone**: `@contextbridge incident: auth service 503` → full incident brief

**Feature 3 (Change Impact) — Day 4**
1. `src/features/impact/impactAnalyzer.js`
2. `src/features/impact/callerFinder.js` — Qdrant search + GitHub code search
3. `src/features/impact/blocks.js`
4. Action handler for "send heads-up" buttons

**Milestone**: `@contextbridge analyze impact of changing UserProfile API` → impact report

**Feature 4 (Expertise Finder) — Day 4-5**
1. `src/ingestion/expertiseIndexer.js` — commit + PR review analysis
2. `src/features/expertise/expertiseScorer.js`
3. `src/features/expertise/blocks.js`

**Milestone**: `@contextbridge who knows Kafka best?` → ranked expert list

---

### Phase 4 — Advanced Features (Days 5-6): Features 1, 5, 6

**Feature 1 (Breaking Change Alerts) — Day 5**
1. `src/github/webhookServer.js`
2. `src/features/breakingChange/diffAnalyzer.js`
3. `src/features/breakingChange/callerScanner.js`
4. `src/features/breakingChange/alerter.js`

**Milestone**: Merge a PR with API change → affected team channels receive alert

**Features 5 & 6 (RFC Routing + Kickoff) — Day 6**
1. `src/integrations/googleDocs.js`
2. `src/integrations/notion.js`
3. `src/features/rfc/rfcRouter.js`
4. `src/features/kickoff/kickoffAssistant.js`

---

### Phase 5 — Polish (Day 7): Error Handling, Tests, Demo Prep

1. Improve error messages for all failure cases
2. Add rate limit queuing for Slack post operations
3. Write 5-10 jest unit tests for core business logic
4. Create demo script with example org + test channels
5. Prepare 3-minute demo video

---

## 15. File / Folder Structure

```
contextbridge/
├── .env                          # Secrets (gitignored)
├── .env.example                  # Template with all required env vars
├── .gitignore
├── docker-compose.yml
├── Dockerfile
├── package.json
├── README.md
│
├── config/
│   └── google-sa.json            # Google service account key (gitignored)
│
├── data/
│   └── contextbridge.db          # SQLite database (gitignored)
│
├── src/
│   ├── index.js                  # Entry point: starts Bolt app + ingestion + cron
│   │
│   ├── slack/
│   │   ├── app.js                # Bolt App initialization (Socket Mode)
│   │   └── handlers/
│   │       ├── mention.js        # app_mention event handler
│   │       ├── actions.js        # Block Kit button action handlers
│   │       └── commands.js       # Slash command handlers (/cb-incident, etc.)
│   │
│   ├── ai/
│   │   ├── claude.js             # Anthropic SDK wrapper (retry, logging)
│   │   ├── intentClassifier.js   # Claude Haiku: classify @mention intent
│   │   ├── embeddings.js         # Voyage AI embedding client (+ fallback)
│   │   └── prompts/
│   │       ├── repoAnalysis.js
│   │       ├── incidentBrief.js
│   │       ├── impactReport.js
│   │       ├── entityExtraction.js
│   │       ├── expertRationale.js
│   │       └── kickoffArtifacts.js
│   │
│   ├── db/
│   │   ├── connection.js         # better-sqlite3 connection + WAL mode
│   │   ├── schema.sql            # Full SQLite schema (all CREATE TABLE)
│   │   └── migrations/
│   │       └── 001_initial.js    # db-migrate migration
│   │
│   ├── cache/
│   │   ├── orgTopology.js        # In-memory org graph cache (refreshed hourly)
│   │   └── nodeCache.js          # Shared node-cache instance with TTL defaults
│   │
│   ├── ingestion/
│   │   ├── scheduler.js          # node-cron job definitions
│   │   ├── githubIngester.js     # Fetch teams, members, repos from GitHub
│   │   ├── slackMatcher.js       # Match GitHub logins to Slack user IDs
│   │   ├── repoAnalyzer.js       # Claude-powered repo understanding + embedding
│   │   ├── expertiseIndexer.js   # Commit + PR review expertise scoring
│   │   ├── slackMessageIndexer.js # Slack message topic indexing
│   │   └── chunker.js            # Code file chunking strategy
│   │
│   ├── knowledge/
│   │   ├── setupQdrant.js        # Create Qdrant collections + indexes
│   │   ├── vectorSearch.js       # Qdrant search wrappers per collection
│   │   └── dependencyGraph.js    # SQLite dependency graph queries
│   │
│   ├── github/
│   │   ├── client.js             # Octokit REST + GraphQL clients
│   │   ├── webhookServer.js      # Express route for GitHub webhooks
│   │   └── webhookHandlers.js    # push, pull_request, member event handlers
│   │
│   ├── features/
│   │   ├── dispatcher.js         # Route intent → feature service
│   │   │
│   │   ├── breakingChange/
│   │   │   ├── diffAnalyzer.js   # Parse PR diff, extract changed endpoints
│   │   │   ├── callerScanner.js  # Find all repos calling changed endpoints
│   │   │   ├── alerter.js        # Post Slack alerts to affected team channels
│   │   │   └── blocks.js         # Block Kit message templates
│   │   │
│   │   ├── incident/
│   │   │   ├── incidentService.js # Orchestrate incident brief assembly
│   │   │   ├── serviceResolver.js # Service name → team lookup
│   │   │   └── blocks.js
│   │   │
│   │   ├── impact/
│   │   │   ├── impactAnalyzer.js  # Change description → affected repos
│   │   │   ├── callerFinder.js    # Qdrant + GitHub code search
│   │   │   └── blocks.js
│   │   │
│   │   ├── expertise/
│   │   │   ├── expertiseScorer.js # Multi-signal scoring and ranking
│   │   │   └── blocks.js
│   │   │
│   │   ├── rfc/
│   │   │   ├── rfcRouter.js       # Fetch doc, extract entities, map to teams
│   │   │   ├── missingStakeholder.js # Rules engine for missing reviewers
│   │   │   └── blocks.js
│   │   │
│   │   └── kickoff/
│   │       ├── kickoffAssistant.js # Project description → team map + artifacts
│   │       └── blocks.js
│   │
│   ├── integrations/
│   │   ├── pagerduty.js          # On-call lookup
│   │   ├── googleDocs.js         # Google Docs content fetcher
│   │   ├── notion.js             # Notion page content fetcher
│   │   └── confluence.js         # Confluence page content fetcher
│   │
│   └── utils/
│       ├── logger.js             # pino logger instance
│       ├── retry.js              # Exponential backoff helper
│       ├── rateLimit.js          # Slack post rate limiter queue
│       └── textUtils.js          # chunking, token counting, HTML stripping
│
└── tests/
    ├── unit/
    │   ├── intentClassifier.test.js
    │   ├── diffAnalyzer.test.js
    │   ├── expertiseScorer.test.js
    │   ├── serviceResolver.test.js
    │   └── chunker.test.js
    └── integration/
        ├── webhookHandler.test.js
        └── vectorSearch.test.js
```

---

## Quick Reference: Environment Variables

| Variable | Required | Description |
|---|---|---|
| `SLACK_BOT_TOKEN` | Yes | `xoxb-...` bot token |
| `SLACK_APP_TOKEN` | Yes | `xapp-...` app-level token for Socket Mode |
| `SLACK_TEAM_ID` | Yes | `T0BDN3DR4HL` |
| `GITHUB_TOKEN` | Yes | Fine-grained PAT for GitHub API |
| `GITHUB_WEBHOOK_SECRET` | Yes | HMAC secret for webhook validation |
| `GITHUB_ORG` | Yes | GitHub org login to analyze |
| `ANTHROPIC_API_KEY` | Yes | Claude API key |
| `VOYAGE_API_KEY` | Recommended | Voyage AI embeddings (can use Claude fallback) |
| `QDRANT_URL` | Yes | `http://localhost:6333` |
| `DATABASE_PATH` | Yes | `./data/contextbridge.db` |
| `PAGERDUTY_API_KEY` | For Feature 2 | PagerDuty REST API key |
| `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` | For Feature 5 | Path to service account JSON |
| `NOTION_API_KEY` | For Feature 5 | Notion integration token |
| `CONFLUENCE_BASE_URL` | For Feature 5 | e.g. `https://acme.atlassian.net` |
| `CONFLUENCE_USER` | For Feature 5 | Atlassian account email |
| `CONFLUENCE_API_TOKEN` | For Feature 5 | Atlassian API token |
| `PORT` | No | HTTP server port (default: 3000) |
| `LOG_LEVEL` | No | `debug`/`info`/`warn`/`error` (default: info) |
| `NODE_ENV` | No | `development`/`production` |

---

*Document version: 1.0 — ContextBridge Hackathon 2026*
*Last updated: 2026-06-29*
