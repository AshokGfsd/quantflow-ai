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

## Telegram setup

Set Telegram up in **Settings → Notifications**, no config file or restart needed:

1. **Bot token.** Create a bot with @BotFather and paste its token. Core checks it with Telegram (`getMe`), then stores it encrypted with `QF_BROKER_ENCRYPTION_KEY` (table `telegram_settings`). The token is never sent back to the browser, and the audit log keeps only the field name.
2. **Chat verification.** Get a one-time code (8 characters, valid 10 minutes) and send it to the bot from the chat that should receive alerts: the private-chat link sends `/start CODE` when you press Start, and the group link adds the bot to a group. **Check for the code** reads the bot's pending messages (`getUpdates`), binds the chat that sent the exact code and acknowledges the messages it read. A bot with a webhook set cannot be used, because Telegram then refuses `getUpdates`.
3. **Test message.** Sends a fixed test text to the verified chat.
4. **Status.** Bot, chat, when it was verified, delivered and undelivered counts, and the last test.
5. **Disconnect.** Deletes the token and chat from Core; delivery history stays.

`QF_TELEGRAM_TOKEN` and `QF_TELEGRAM_CHAT_ID` in `runtime/core/config.env` still work and take precedence; the Settings page then shows that Telegram is set in config.env and offers only the test message.

## Failed updates

A failed `scripts/update.sh` stops the service, so Core cannot report it. The script sends one Telegram message itself when the role's `runtime/<role>/config.env` holds `QF_TELEGRAM_TOKEN` and `QF_TELEGRAM_CHAT_ID`. The token is passed to curl on standard input, not on its command line. The AI server's config has no Telegram settings by default, so add them there to get alerts for AI updates.

## Limits

- Telegram delivery is attempted once per event and only within five minutes of the event. There is no automatic retry, so check the Automation screen as well.
- The storage check covers Core only. The AI server's disk is not watched yet.
