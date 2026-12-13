# API reference

Generated from the route table in `apps/api/app.mjs` (178 routes at the time of writing). Regenerate it when routes change; a script test is not yet in place for that.

## Rules that apply to every route

- **Sign-in.** Every `/api` route needs the session cookie, except the five listed under *Open routes*. A missing or expired session gets 401 `Authentication required`.
- **Writes.** Any request that is not GET or HEAD must send the dashboard `Origin` and a JSON body. Otherwise it gets 403 `Origin or content type rejected`. Bodies are limited to 1 MB.
- **Errors.** Only messages that start with `Invalid ` (and a few fixed prefixes) reach the browser. Anything else becomes a generic 503, and details stay in the server log.
- **Responses** carry `Cache-Control: no-store`.
- **Audit.** Writes are recorded with field names only, never values.
- **Conditional routes.** Some routes are registered only when their feature is configured (for example the broker, news, Telegram and AI routes), so a route in this list can return 404 on a server where that feature is off.
- **Unknown paths** under `/api` return 404 `Endpoint unavailable`.

## Open routes (no session)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness. Reports `mode: PAPER` and `liveExecution: false`. |
| GET | `/api/ready` | Readiness. 503 with no detail when the database is unreachable. |
| POST | `/api/login` | Password and, when enabled, authenticator code. Five failures lock logins for a while. |
| GET | `/api/brokers/:provider/callback` | Broker OAuth return (`upstox` or `zerodha`). Needs the short-lived state cookie and redirects. |
| POST | `/api/brokers/upstox/token-webhook/:secret` | Upstox token notification. The secret is part of the path. |

## Signed-in routes

Grouped by path prefix. The list shows method and path only; request fields are validated in the handler and are documented on each feature's page.

### `/api/brokers`

| Method | Path |
| --- | --- |
| GET | `/api/brokers` |
| POST | `/api/brokers/upstox/analytics-token` |
| POST | `/api/brokers/upstox/analytics-token/remove` |
| GET | `/api/brokers/upstox/token-request` |
| POST | `/api/brokers/upstox/token-request/settings` |
| POST | `/api/brokers/upstox/token-request` |
| POST | `/api/brokers/:provider/setup` |
| POST | `/api/brokers/:provider/authorize` |
| POST | `/api/brokers/:provider/disconnect` |
| GET | `/api/brokers/:provider/data/:resource` |
| POST | `/api/brokers/:provider/history-sync` |
| POST | `/api/brokers/:provider/history` |

### `/api/integrations`

| Method | Path |
| --- | --- |
| GET | `/api/integrations` |
| POST | `/api/integrations/:id/test` |

### `/api/user`

| Method | Path |
| --- | --- |
| GET | `/api/user` |
| POST | `/api/user/settings` |

### `/api/security`

| Method | Path |
| --- | --- |
| GET | `/api/security/events` |

### `/api/audit-log`

| Method | Path |
| --- | --- |
| GET | `/api/audit-log` |

### `/api/automation`

| Method | Path |
| --- | --- |
| GET | `/api/automation/telegram` |
| POST | `/api/automation/telegram/token` |
| POST | `/api/automation/telegram/link` |
| POST | `/api/automation/telegram/verify` |
| POST | `/api/automation/telegram/test` |
| POST | `/api/automation/telegram/disconnect` |
| GET | `/api/automation/status` |
| GET | `/api/automation/archive-sync` |
| POST | `/api/automation/archive-sync` |
| GET | `/api/automation/paper` |
| GET | `/api/automation/paper/decisions` |
| POST | `/api/automation/paper/arm` |
| POST | `/api/automation/paper/disarm` |
| POST | `/api/automation/schedule` |
| GET | `/api/automation/events` |
| POST | `/api/automation/acknowledge` |
| GET | `/api/automation/reports` |
| POST | `/api/automation/report` |
| GET | `/api/automation/center` |
| POST | `/api/automation/center/check` |
| POST | `/api/automation/center/start` |
| POST | `/api/automation/center/stop` |
| GET | `/api/automation/jobs` |
| POST | `/api/automation/jobs` |
| POST | `/api/automation/jobs/run` |
| POST | `/api/automation/stop` |

### `/api/storage`

| Method | Path |
| --- | --- |
| GET | `/api/storage` |
| POST | `/api/storage/retention` |
| POST | `/api/storage/prune` |

### `/api/sandbox`

| Method | Path |
| --- | --- |
| GET | `/api/sandbox/status` |
| POST | `/api/sandbox/setup` |
| GET | `/api/sandbox/commands` |
| POST | `/api/sandbox/commands` |
| POST | `/api/sandbox/review` |

### `/api/news`

| Method | Path |
| --- | --- |
| GET | `/api/news` |
| GET | `/api/news/feeds` |
| POST | `/api/news/feeds` |
| POST | `/api/news/feeds/:id/enabled` |
| POST | `/api/news/feeds/:id/remove` |
| POST | `/api/news/feeds/refresh` |
| GET | `/api/news/sentiment-status` |
| POST | `/api/news/sentiment-enable` |
| POST | `/api/news/sentiment-disable` |
| POST | `/api/news/sentiment-process` |
| GET | `/api/news/sentiment-export` |
| POST | `/api/news/sentiment-import` |
| POST | `/api/news/refresh` |

### `/api/market`

| Method | Path |
| --- | --- |
| GET | `/api/market/watchlists` |
| POST | `/api/market/watchlists` |
| POST | `/api/market/watchlists/:id/remove` |
| POST | `/api/market/search` |
| POST | `/api/market/depth` |
| POST | `/api/market/option-chain` |
| GET | `/api/market/calendar` |
| POST | `/api/market/calendar/sync` |
| GET | `/api/market/status` |
| POST | `/api/market/watch` |
| POST | `/api/market/start` |
| POST | `/api/market/stop` |

### `/api/instruments`

| Method | Path |
| --- | --- |
| GET | `/api/instruments/names` |

### `/api/live`

| Method | Path |
| --- | --- |
| GET | `/api/live/readiness` |

### `/api/compliance`

| Method | Path |
| --- | --- |
| GET | `/api/compliance` |
| POST | `/api/compliance` |
| POST | `/api/compliance/review` |
| POST | `/api/compliance/static-ip-check` |
| GET | `/api/compliance/export` |

### `/api/mode`

| Method | Path |
| --- | --- |
| GET | `/api/mode` |

### `/api/cluster`

| Method | Path |
| --- | --- |
| GET | `/api/cluster` |
| POST | `/api/cluster/control` |
| POST | `/api/cluster/heartbeat` |

### `/api/scanner`

| Method | Path |
| --- | --- |
| GET | `/api/scanner` |
| POST | `/api/scanner/config` |
| POST | `/api/scanner/run` |

### `/api/ai`

| Method | Path |
| --- | --- |
| GET | `/api/ai/status` |
| POST | `/api/ai/pair` |
| POST | `/api/ai/disconnect` |
| POST | `/api/ai/rotate-key` |
| POST | `/api/ai/confirm-rotation` |
| GET | `/api/ai/pairing-audit` |
| GET | `/api/ai/ml/candidate-status` |
| POST | `/api/ai/ml/candidate-arm` |
| POST | `/api/ai/ml/candidate-stop` |
| POST | `/api/ai/ml/candidate-check` |
| GET | `/api/ai/ml/status` |
| POST | `/api/ai/ml/` |
| POST | `/api/ai/archive/candles` |
| GET | `/api/ai/archive-status` |
| GET | `/api/ai/model-status` |
| POST | `/api/ai/model-settings` |
| POST | `/api/ai/model-control` |
| POST | `/api/ai/strategy` |
| POST | `/api/ai/context-chat` |
| GET | `/api/ai/conversations` |
| GET | `/api/ai/conversations/:id` |
| POST | `/api/ai/conversations/turn` |
| POST | `/api/ai/conversations/:id/rename` |
| POST | `/api/ai/conversations/:id/remove` |
| POST | `/api/ai/chat-stream` |
| POST | `/api/ai/chat` |

### `/api/ml`

| Method | Path |
| --- | --- |
| GET | `/api/ml/core-model` |
| POST | `/api/ml/core-model/sync` |
| GET | `/api/ml/core-model/registry` |
| POST | `/api/ml/core-model/activate` |
| GET | `/api/ml/core-model/registry/:id/paper-check` |
| POST | `/api/ml/core-model/reject` |
| POST | `/api/ml/core-model/remove` |
| POST | `/api/ml/core-predict` |

### `/api/session`

| Method | Path |
| --- | --- |
| GET | `/api/session` |

### `/api/logout`

| Method | Path |
| --- | --- |
| POST | `/api/logout` |

### `/api/paper`

| Method | Path |
| --- | --- |
| POST | `/api/paper/account` |
| GET | `/api/paper/account` |
| POST | `/api/paper/account/reset` |
| GET | `/api/paper/account/resets` |
| GET | `/api/paper/valuation` |
| GET | `/api/paper/export` |
| GET | `/api/paper/accounting` |
| GET | `/api/paper/cost-model` |
| POST | `/api/paper/cost-model` |
| GET | `/api/paper/risk` |
| POST | `/api/paper/risk` |
| GET | `/api/paper/pending-matcher` |
| POST | `/api/paper/pending-matcher/arm` |
| POST | `/api/paper/pending-matcher/disarm` |
| GET | `/api/paper/pending` |
| POST | `/api/paper/pending` |
| POST | `/api/paper/pending/:id/cancel` |
| POST | `/api/paper/pending/:id/evaluate` |
| GET | `/api/paper/history` |
| GET | `/api/paper/tax-export` |
| POST | `/api/paper/emergency` |
| POST | `/api/paper/halt` |
| POST | `/api/paper/order` |

### `/api/system`

| Method | Path |
| --- | --- |
| GET | `/api/system/health` |

### `/api/research`

| Method | Path |
| --- | --- |
| GET | `/api/research/scans` |
| GET | `/api/research/scans/:id` |
| POST | `/api/research/scans` |
| POST | `/api/research/validate` |
| GET | `/api/research/backtests` |
| GET | `/api/research/backtests/:id` |
| POST | `/api/research/backtests/:id/remove` |
| POST | `/api/research/portfolio-backtest` |
| POST | `/api/research/backtest` |

### `/api/strategies`

| Method | Path |
| --- | --- |
| GET | `/api/strategies` |
| POST | `/api/strategies` |
| GET | `/api/strategies/:id` |
| GET | `/api/strategies/:id/versions` |
| POST | `/api/strategies/:id/revise` |
| POST | `/api/strategies/:id/publish` |
| POST | `/api/strategies/:id/validate` |
| POST | `/api/strategies/:id/pause` |
| POST | `/api/strategies/import` |
| GET | `/api/strategies/:id/export` |
| POST | `/api/strategies/:id/duplicate` |
| POST | `/api/strategies/:id/rollback` |
| POST | `/api/strategies/:id/archive` |

## Not covered here

Request and response field lists. The handlers are the source of truth; each feature page under `docs/` describes the fields that matter to its screen.
