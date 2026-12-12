# Notifications

Core records each event in `automation_events`. Events show on the Automation screen, where you can acknowledge them. With Telegram configured, each event also sends one fixed message, which never includes instrument names, prices, account data or credentials. Each event id is deterministic, so the same condition is stored and sent once.

| Event | Raised when | Raised by | Event id (deduplication) |
| --- | --- | --- | --- |
| `PAPER_FILL` | A simulated fill is recorded | Paper ledger, runner, matcher | per fill |
| `DAILY_REPORT` | The daily report is generated | Report schedule | per day |
| `EMERGENCY_STOP` / `PAPER_RESUME` | Paper execution is paused or resumed | Owner action | per action |
| `BROKER_AUTH_REQUIRED` | A configured broker is not authorized between 08:30 and 15:30 IST on a verified trading day | Health watcher, every minute; the scheduled broker check | `broker-auth:<provider>:<day>` |
| `AI_SERVER_DOWN` / `AI_SERVER_RESTORED` | A paired AI server fails two checks a minute apart, then answers again | Health watcher | `ai-down:<minute>`, `ai-up:<minute>` |
| `MARKET_FEED_FAILURE` | The subscribed price feed is in error, needs re-authorization, or is still reconnecting after a minute, during the session on a trading day | Health watcher | `feed:<minute>`; not repeated until the feed reconnects |
| `RISK_LIMIT_HIT` | A paper risk limit blocks a buy (daily orders, open positions, open cost, daily buy value, daily realized or marked loss, per-instrument cost, open unrealized loss) | Paper runner, pending matcher, manual orders | `risk:<limit>:<day>` |
| `ORDER_REJECTED` | An automated paper decision is `REJECT`, or its execution is blocked or unconfirmed for a reason other than a risk limit | Paper runner | `rejected:<decision id>` |
| `RECONCILIATION_FAILURE` | The paper ledger fails reconciliation | Health watcher, every 5 minutes; the market-close job | `reconcile:<day>` |
| `TRAINING_FINISHED` | An ML training job succeeded or failed in the last 24 hours | Health watcher, every 5 minutes | `training:<job id>` |
| `STORAGE_LOW` | Core's disk has under 2 GiB or under 10% free | Health watcher, every 5 minutes | `storage:<day>` |
| `AUTOMATION_STARTED` / `AUTOMATION_STOPPED` | Start All starts at least one operation, or Stop All runs | Owner action on Automation | per action |
| `AUTOMATION_CHECKS_FAILED` | The scheduled system health verification finds a failing check | Daily schedule | `checks-failed:<day>` |

## Failed updates

A failed `scripts/update.sh` stops the service, so Core cannot report it. The script sends one Telegram message itself when the role's `runtime/<role>/config.env` holds `QF_TELEGRAM_TOKEN` and `QF_TELEGRAM_CHAT_ID`. The token is passed to curl on standard input, not on its command line. The AI server's config has no Telegram settings by default, so add them there to get alerts for AI updates.

## Limits

- Telegram delivery is attempted once per event and only within five minutes of the event. There is no automatic retry, so check the Automation screen as well.
- The storage check covers Core only. The AI server's disk is not watched yet.
