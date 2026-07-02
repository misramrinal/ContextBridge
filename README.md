# ContextBridge

**AI-Powered Cross-Team Dependency Agent for Slack**

ContextBridge is a Slack-native AI agent that acts as the living knowledge brain of an engineering organization. It ingests org topology (teams, members, repos), builds an AI-generated understanding of what every service does and how they depend on each other, and answers cross-team questions instantly via `@mention` — no pinging teammates, no meetings.

Built for **Slack Hackathon 2026 · Slack Agents for Organizations Track**.

---

## Features

| # | Feature | Trigger | What it does |
|---|---|---|---|
| 1 | **Proactive Breaking Change Alerts** | GitHub webhook (PR merged) | Detects changed API endpoints, finds every caller via the dependency graph, DMs affected team channels before it breaks in prod |
| 2 | **Incident Command Mode** | `@contextbridge incident: <service> <error>` | Resolves owning team, on-call engineer, downstream blast radius, and recent deployments into one brief |
| 3 | **Change Impact Analyzer** | `@contextbridge analyze impact of changing <api>` | Finds every caller of an endpoint before you ship a change, with severity ratings and file-level links |
| 4 | **Expertise Finder** | `@contextbridge who knows <topic>` | Ranks engineers by commit history, PR reviews, and topic relevance — not just "who owns the team" |
| 5 | **RFC & Design Doc Routing** | `@contextbridge review this RFC: <text or URL>` | Extracts entities from a design doc, maps to owning teams, flags missing stakeholders |
| 6 | **Project Kickoff Assistant** | `@contextbridge I'm building <description>` | Maps a new project to the teams you need, surfaces reusable existing services, drafts kickoff messages |

Plus: lightweight **conversational follow-up memory** — short pronoun-based follow-ups ("which channels?", "why?") in the same channel are answered using the bot's last response instead of falling back to a generic "I'm not sure."

---

## Architecture

```
Slack (Socket Mode) ──▶ Intent Classifier (Claude) ──▶ Feature Dispatcher ──▶ Response (Block Kit)
                                                              │
                              ┌───────────────────────────────┼───────────────────────────────┐
                              ▼                               ▼                               ▼
                     SQLite (org graph,              GitHub Webhooks               PagerDuty / Notion /
                     dependency graph,                (breaking change              Google Docs / Confluence
                     FTS5 search)                      detection)                   (optional integrations)
```

- **Slack layer**: `@slack/bolt` in Socket Mode — no public URL needed for the bot itself.
- **AI layer**: Anthropic Claude — `haiku` for fast intent classification, `sonnet` for entity extraction / analysis. Supports both a direct Anthropic API key and a proxied endpoint (e.g. an internal gateway) via `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`.
- **Knowledge store**: SQLite (`better-sqlite3`) holds org topology, repos, API endpoints, the service dependency graph, and expertise scores. SQLite FTS5 provides full-text search in place of a vector DB — no external services required to run.
- **GitHub layer**: Octokit REST/GraphQL for ingestion; an Express webhook server (HMAC-verified) for real-time breaking-change detection. Gracefully no-ops without a token — falls back to seeded demo data.
- **Optional integrations**: PagerDuty (on-call), Google Docs / Notion / Confluence (RFC content) — all degrade gracefully to sensible fallbacks (team lead instead of on-call, raw pasted text instead of a fetched doc) when not configured.

---

## Project Structure

```
src/
├── index.js                       Entry point — boots DB, knowledge base, cron, Slack, webhook server
├── config/index.js                Zod-validated environment config
├── utils/logger.js                pino structured logger
├── db/
│   ├── schema.sql                 Full SQLite schema (org graph, dependencies, FTS5 tables)
│   ├── sqlite.js                  DB singleton (WAL mode)
│   └── fts.js                     Full-text search helpers (repos, members)
├── ai/
│   ├── client.js                  Shared Anthropic client (direct key or proxy) + completion helpers
│   └── intentClassifier.js        Classifies each @mention into one of 7 intents
├── cache/
│   ├── orgTopology.js             In-memory org graph, refreshed from SQLite
│   └── conversationContext.js     Per-channel short-term memory for follow-up questions
├── github/client.js                Octokit REST/GraphQL client (no-ops without a token)
├── integrations/
│   ├── pagerduty.js                On-call resolver (falls back to team lead)
│   └── docFetcher.js               Google Docs / Notion / Confluence content fetcher
├── ingestion/
│   ├── bootstrap.js                Startup orchestration + cron schedule
│   ├── orgIngestion.js             GitHub org/teams/repos → SQLite
│   ├── repoIndexer.js              Per-repo Claude analysis → ai_summary + API surface
│   ├── expertiseIndexer.js         Commit history → topic expertise scores
│   ├── slackSync.js                Slack workspace member sync
│   └── seedData.js                 Demo org data (6 teams, 9 repos, 20 dependencies) + team channel creation
├── features/                       One file per feature — all 6 + follow-up handler
├── slack/
│   ├── app.js                      Bolt app (Socket Mode)
│   └── handlers/
│       ├── mention.js               @mention → intent classify → dispatch → reply
│       └── actions.js               Block Kit button handlers (ack/snooze/broadcast/resolve/etc.)
└── webhooks/githubWebhook.js       GitHub webhook receiver (HMAC-verified) + local test endpoint

tests/                              Jest unit tests (DB, org topology cache, intent classifier)
smoke-test.js                       Quick module health check — no Slack/GitHub credentials needed
```

---

## Setup

### Prerequisites

- Node.js 18+
- A Slack workspace where you can create/install an app
- An Anthropic API key (or an internal proxy exposing the same API surface)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Copy `.env.example` to `.env` and fill in the required values:

```bash
cp .env.example .env
```

| Variable | Required | Notes |
|---|---|---|
| `SLACK_BOT_TOKEN` | ✅ | Bot User OAuth Token (`xoxb-...`) |
| `SLACK_APP_TOKEN` | ✅ | App-Level Token with `connections:write` (`xapp-...`) — needed for Socket Mode |
| `SLACK_SIGNING_SECRET` | ✅ | From app Basic Information |
| `SLACK_TEAM_ID` | ✅ | Workspace ID (starts with `T`) |
| `ANTHROPIC_API_KEY` | ✅* | Direct Anthropic key. *Not required if using a proxy (below) |
| `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` | optional | Use instead of a direct API key to route through an internal Claude-compatible proxy |
| `GITHUB_TOKEN` / `GITHUB_ORG` | optional | Fine-grained PAT with `read:org`, `repo`, `read:user`. Without it, the bot seeds demo org data automatically |
| `GITHUB_WEBHOOK_SECRET` | optional | Required for real GitHub webhook HMAC validation (Feature 1) |
| `PAGERDUTY_API_KEY` | optional | Falls back to team lead as on-call when absent |
| `NOTION_API_KEY` / `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` / `CONFLUENCE_*` | optional | RFC Routing falls back to accepting pasted text directly when absent |

### 3. Slack app configuration

In your Slack app at [api.slack.com/apps](https://api.slack.com/apps):

1. **Socket Mode** → enable, generate an App-Level Token with `connections:write`
2. **Event Subscriptions** → enable, subscribe to bot event `app_mention`
3. **OAuth & Permissions** → Bot Token Scopes: `app_mentions:read`, `chat:write`, `channels:history`, `channels:read`, `channels:manage` (needed to auto-create team channels for the demo dataset), `users:read`
4. **Install App** to your workspace

Invite the bot to any channel with `/invite @YourBotName`.

### 4. Run

```bash
npm start        # production
npm run dev       # nodemon, auto-restart on change
```

On first run, if no GitHub token is configured, the bot seeds a demo organization (6 teams, 9 repos, a 20-edge service dependency graph, and per-topic expertise scores) and — if the `channels:manage` scope is granted — creates real Slack channels for each demo team (`#team-payments`, `#team-identity`, etc.).

### 5. Test it

```
@YourBotName who owns the payments service?
@YourBotName incident: auth-service 503 errors
@YourBotName who knows Kafka best?
@YourBotName analyze impact of changing POST /api/v1/verify
@YourBotName review this RFC: <paste text or a Google Docs/Notion/Confluence URL>
@YourBotName I'm building a notification system that hooks into payments and the event bus
```

---

## GitHub Webhook (Feature 1)

Two ways to trigger breaking-change detection:

- **Real webhook**: point a GitHub repo webhook at `POST http://<host>:3001/webhooks/github` (events: Pull requests), with the secret matching `GITHUB_WEBHOOK_SECRET`.
- **Local test endpoint** (no public URL / GitHub token needed):

```bash
curl -X POST http://localhost:3001/test/breaking-change \
  -H "Content-Type: application/json" \
  -d '{
    "repoFullName": "demo-org/auth-service",
    "endpointMethod": "POST",
    "endpointPath": "/api/v1/verify",
    "changeType": "modified",
    "breaking": true,
    "changeSummary": "Token verify response now returns a claims object instead of flat fields"
  }'
```

---

## Testing

```bash
npm test          # Jest unit tests (DB schema, org topology cache, intent classifier)
npm run smoke     # Fast module load/health check — no live Slack/Claude connection required
```

Live intent-classification tests are skipped automatically if `ANTHROPIC_API_KEY`/proxy credentials aren't configured.

---

## Design Notes

- **No vector DB required.** SQLite FTS5 (`porter unicode61` tokenizer) handles semantic-ish search over repo summaries and member profiles, keeping the whole stack to a single `.db` file.
- **Everything degrades gracefully.** No GitHub token → demo data. No PagerDuty → team lead. No Notion/Google key → paste raw text. The bot is always usable, just with progressively richer data as integrations are added.
- **Conversation memory is intentionally lightweight.** Context is stored per-channel (not per-thread or per-user) with a 30-minute TTL, since the bot replies directly in-channel rather than in threads. A short pronoun-heavy message ("which channels?", "why?") is treated as a follow-up and answered by grounding Claude in the bot's last response; anything else re-runs full intent classification.
- **In-memory report stores** (`impactReports`, `rfcReports`, `kickoffReports` Maps in each feature file) back the "Send to all teams" buttons — acceptable for a single-process deployment; would move to Redis/DB for horizontal scaling.

---

## Documentation

- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — full architecture, data model, and Claude prompt reference
- [PHASE_PLAN.md](PHASE_PLAN.md) — the 5-phase build order this project followed
