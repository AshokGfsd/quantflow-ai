# Security events and audit log

Both are stored in the Core database (migration 033), shown in **Settings**, kept for a year (pruned daily), and included in Core backups.

## Security events

| Event | Recorded when |
| --- | --- |
| Signed in | A sign-in succeeds |
| Sign-in failed | The password, or the authenticator code, is wrong (the detail says which) |
| Sign-in throttled | Five failures in a row block further attempts for a while |
| Signed out | The owner signs out |
| Request from another site rejected | A POST arrives without the dashboard's own origin or as non-JSON |
| Request without a valid session | An API call is made without a valid session (the session check itself is not counted) |
| Webhook delivery rejected | The Upstox token webhook refuses a delivery |

**Stored for each event:** the time, the client address (the first `X-Forwarded-For` entry from the reverse proxy, which is the only thing that can reach Core), the browser's user-agent and a short detail.

**Throttling:** each kind is limited to 30 entries a minute, so a flood of bad requests cannot fill the table.

## Audit log

**What's recorded:** every successful POST that changes something: settings, risk limits, cost model, compliance, strategies, automation and emergency controls, broker and AI connections, sandbox, scanner, paper orders.

**What's left out:** requests that only read, chat or run research, such as instrument search, depth, option chain, history, AI chat and backtests.

**Each entry holds:**
- the route, for example `POST /api/strategies/:id/rollback`
- its parameters, for example `id=…`
- the field names sent
- the values of fields that are numbers or yes/no **and** whose names do not suggest a secret (token, secret, password, key, code, confirmation, file and similar)

Text values are never stored, so names, notes, tokens and secrets never reach the log. Strategy revisions also keep their own history in the strategy audit table.

## API

`GET /api/security/events` and `GET /api/audit-log` return the latest 200 entries.
