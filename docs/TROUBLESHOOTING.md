# Troubleshooting

Each entry is a symptom the code produces, what it means and what to check. Server logs hold the detail that the dashboard hides on purpose, so read them first: `docker compose -f docker-compose.core.yml logs --tail 200 SERVICE` on Core (services: `mysql`, `redis`, `migrate`, `core`) or `-f docker-compose.ai.yml` on the AI server.

## Sign-in and the dashboard

| Symptom | Meaning | Check |
| --- | --- | --- |
| "Login temporarily limited" | Five failed sign-ins in a row, or another sign-in is still running. | Wait, then sign in again. A failure is also recorded in the audit log (`AUDIT_LOG.md`). |
| 401 "Authentication required" on every call | The session cookie is missing or expired. Sessions last 8 hours. | Sign in again. Behind a proxy, check that cookies reach the browser. |
| 403 "Origin or content type rejected" | A write came from another origin or without a JSON body. | Open the dashboard at the address configured as its origin. A different host name or port is refused. |
| Any data page shows a generic 503 | Core could not do the work. The reason is only in the log. | `GET /api/ready`. If it is 503, MySQL or Redis is unreachable (see below). |

## Core and its database

| Symptom | Meaning | Check |
| --- | --- | --- |
| `/api/ready` returns 503, `/api/health` returns 200 | The process is up but a dependency is not. | `bash deploy.sh verify-core`, then the MySQL and Redis container logs. |
| Core refuses to start | The migration history differs from the files, or Redis is not configured. | Compare `database/migrations` with the applied list. Never edit an applied migration. See `RUNTIME_HARDENING.md`. |
| Data returns after MySQL comes back | Expected. `RECOVERY_TESTS.md` lists the test. | Nothing to do. |

## AI server

| Symptom | Meaning | Check |
| --- | --- | --- |
| "AI gateway unavailable or rejected request" | Core collapses every non-OK gateway answer into this one message. The cause may be a network failure, a bad signature, a busy worker or a refused path. | The gateway log shows the real status. `bash deploy.sh verify-ai --public-origin https://YOUR-AI-HOST`. |
| ML Research shows "Worker: Unavailable", or News sentiment cannot run | The research and sentiment workers are optional services. They are not started by the installer's default install, and they never run together (memory). The dashboard now says "the research worker is not running on the AI server" when nothing is listening. | On the AI server run `./deploy.sh research-enable` (or `sentiment-enable`). `docker compose -f docker-compose.ai.yml --profile research ps` should show `research` healthy. Model Manager's "Research worker: idle" is only the gateway's job lane. |
| 429 "AI worker busy" | The lane is full (at most 4 jobs wait per lane). | Retry later. See `AI_GATEWAY.md`. |
| Signed requests refused after a clock change | The signature window is short and nonces are single use. | Fix the clock on both servers. |
| An update fails with "history" refused | The AI server is older than Core. | Update the AI server first. |
| Pairing code rejected | Codes are single use, expire quickly and lock out after five failures. | Issue a new code (`AI_PAIRING.md`). |

## Market data and paper trading

| Symptom | Meaning | Check |
| --- | --- | --- |
| Orders refused for a stale or missing quote | A quote must be under the account's age limit and the market in its normal session. | Subscribe the instrument in Market Watch, and confirm the broker is authorized (`MARKET_FEED.md`). |
| An automatic strategy does nothing | It is not armed, the entry stop is on, the session is closed, or the candles for the minute are incomplete. | Automation screen and the decision records in the Trade Journal (`PAPER_AUTOMATION.md`). |
| A decision shows `BLOCKED` | A risk limit named in the record stopped it. | `RISK_MANAGEMENT.md`. |
| Paper account refuses fills | Execution is paused. | Resume it first (`EMERGENCY_CONTROLS.md`). |
| Broker token expired | Upstox tokens expire daily. | Reauthorize in Connections (`BROKER_SETUP.md`, `UPSTOX_TOKEN_REQUEST.md`). |

## Research and news

| Symptom | Meaning | Check |
| --- | --- | --- |
| Archive backtest says range not covered | The inventory has no candles for that range, or a gap would be hidden. | Archive sync status (`HISTORICAL_ARCHIVE.md`). |
| Feed shows an error | The URL was refused (private address, redirect, over 2 MB, over 30 seconds) or it is not RSS or Atom. | The feed's error text in News Feeds (`NEWS_FEEDS.md`). |
| A model cannot be activated | It has not passed the paper check. | `ML_RESEARCH.md`. |

## Backups

Restore drills are in `BACKUP_RESTORE.md`, `AI_RECOVERY.md` and `RESEARCH_RECOVERY.md`. A backup you have not restored is not a backup you know works.
| ML Research shows "Not enabled (configuration)" | The optional research worker is not running on the AI server. Run `./deploy.sh research-enable` there. This is a setting, not an outage. |
| ML Research shows "Unreachable (outage or network)" | Core could not connect to the AI server (network error or timeout). Check the AI server is up and its HTTPS address works. |
| ML Research shows "Pairing problem" | The AI server rejected Core's signed request (HTTP 401 or 403). Pair again in AI Workspace. |
| "Operation unavailable; verify current state before retry" | Older Core builds show this for any AI server failure. Current builds name the cause. Update Core. |
| Upstox login page says `UDAPI100068` (check client_id and redirect_uri) | Upstox's own wording: one or both do not match the app. The key sent as `client_id` is not the API key of the app that has this redirect URL registered, or the redirect URL is not registered exactly as Core sends it. | Compare against [docs/UPSTOX_AUDIT.md](UPSTOX_AUDIT.md): the key must be the app's API key (not an access or analytics token), and the redirect URL registered on that same app must equal the callback shown in Connections. Core does not reject unusual key shapes because Upstox does not document one. |
