# Architecture

QuantFlow AI is a private paper-trading and research terminal on two servers. Live trading is locked (`LIVE_TRADING.md`).

```
Browser ──HTTPS──> Trading Core (server 1)                 AI Intelligence (server 2)
                   ┌──────────────────────────┐            ┌──────────────────────────────┐
                   │ web (React/Vite, static) │            │ gateway (FastAPI)            │
                   │ API (Node 22, Express 5) │──signed───>│  ├─ ollama (language models) │
                   │ MySQL 8   Redis          │   HTTPS    │  ├─ research worker (DuckDB, │
                   │ paper ledger, runner     │            │  │   LightGBM)               │
                   │ broker adapters (Upstox) │            │  └─ sentiment worker (FinBERT)│
                   └──────────────────────────┘            └──────────────────────────────┘
```

## Trading Core

| Part | Where | Role |
| --- | --- | --- |
| Dashboard | `apps/web` | React single page app, served by the API as static files. It polls; there is no push channel. |
| API | `apps/api/app.mjs` | Sign-in, sessions in Redis, every `/api` route (`API_REFERENCE.md`). |
| Paper engine and store | `packages/paper-engine`, `packages/paper-store` | Order checks, fills, charges, FIFO accounting, in MySQL transactions. |
| Strategy engine | `packages/strategy-engine`, `strategy-store` | Indicators, rule evaluation, published strategy revisions. |
| Automation | `packages/automation` | The paper runner and pending-order matching. |
| Market data | `packages/market-data` | Upstox quote feed, exchange calendar, snapshots. |
| Broker adapters | `packages/broker-adapters` | Upstox and Zerodha authorization, sandbox orders (sandbox host only). |
| ML | `packages/ml` | Core model registry, scoring, paper check. |
| Research | `packages/research` | Backtests and archive ranges. |
| News | `packages/news` | Feeds, relevance, sentiment import. |
| Security and audit | `packages/security`, `packages/compliance` | Audit log, compliance settings. |

## AI Intelligence

| Part | Where | Role |
| --- | --- | --- |
| Gateway | `services/ai-intelligence` | The only public service. Verifies HMAC signatures, queues jobs and proxies to the workers. |
| Ollama | container | Language models. Loopback only. |
| Research worker | `services/research-worker`, `services/historical-archive`, `services/ml-engine` | Archive in DuckDB and Parquet, LightGBM training. |
| Sentiment worker | `services/finbert` | FinBERT classification. |

## Boundaries that hold the design together

- **No order path on the AI side.** The AI client imports no broker code, the gateway has no order or broker route, and the AI server holds no broker credentials. `scripts/test_safety_rules.py` checks this on every CI run (`SECURITY_REVIEW.md`).
- **Core calls the AI server, never the other way.** Requests are signed (`SERVER_PAIRING.md`).
- **Broker credentials stay on Core**, encrypted.
- **MySQL, Redis and Ollama are not published.** Only the gateway's HTTPS port is exposed.
- **Paper by default.** The mode is reported as `PAPER` and `liveExecution: false` on `/api/health`.

## Data

MySQL holds the paper ledger, strategies, settings, audit and news (`DATABASE.md`). Redis holds sessions and throttling. The AI server keeps pairing state in a private SQLite file and the research archive on a volume.

## Known limits of this design

- Indicators are recomputed per call (`PERFORMANCE_REPORT.md`).
- The dashboard polls, so freshness depends on each page's interval.
- Each server is a single instance. There is no failover, and recovery is by restore (`BACKUP_RESTORE.md`).
