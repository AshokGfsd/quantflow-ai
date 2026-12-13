# Durable paper execution

MySQL 8.4/InnoDB stores account limits, cash, positions and immutable-by-application fill records. Each execution locks the account row, checks the account-scoped order ID, validates the quote against the stored limits, and writes all changes in one transaction. A duplicate with the same order intent returns the existing receipt; reuse for a different intent is rejected. If commit outcome is unknown, retry only the same order ID and intent. No broker calls exist.

Configure QF_DB_HOST, QF_DB_PORT, QF_DB_USER, QF_DB_PASSWORD, QF_DB_NAME in the environment. Use a private database and never expose MySQL publicly. Run npm install --ignore-scripts and npm run test:mysql against a dedicated disposable MySQL 8.4 test database only; tests create records. CI starts a disposable service. Migration is additive/idempotent for the initial schema but does not implement a migration history or upgrade orchestration. Production must use a separate migration identity, least-privilege runtime identity and tested backups.

Direct mysql2 is used for this critical transaction path (rather than Knex) with bound parameters and exact integer strings. Dependencies need lockfile generation and audit in an environment with registry access. No Redis coordination is necessary for account serialization, and Redis is not yet implemented.

This remains a paper-only library with caller-supplied quotes (trusted internal caller only). No authenticated feed, fees, slippage, API, full portfolio limits, immutable database permissions or production recovery drills yet. Never connect a real account to this store.

## Resetting the virtual account

**Settings → Paper account → Reset the virtual account** starts again with new virtual cash (`POST /api/paper/account/reset` with `{"cash": "<paise>", "confirmation": "RESET_PAPER_ACCOUNT"}`). Nothing is deleted:

- In one transaction, the fills, fill sequence numbers, charges, positions and pending orders of the `owner` account move to a new halted archive account, `owner:archived:<epoch ms>`. Open pending orders in the archive are marked cancelled, since they can never fill there.
- The `owner` account keeps its risk limits, loss limits, cost model and entry controls, and gets the new cash as both initial and current cash. Daily loss limits therefore count from the fresh ledger.
- `paper_account_resets` (migration 036) records each reset: when it happened, the fill count, the open positions and pending orders moved, the final cash and the new capital. A `PAPER_ACCOUNT_RESET` notification is raised.
- Archived ledgers stay readable: `GET /api/paper/history?account=owner:archived:<ms>` and `GET /api/paper/tax-export?account=…`. The Settings page lists past resets with a tax CSV for each. Only archive IDs recorded in `paper_account_resets` are accepted.
- The reset is refused while paper automation or pending matching is armed. Use Stop All first.

## Retention and database storage

**Settings → Data and storage** shows the database size (MySQL's table statistics) and its largest tables. It also sets how long operational records are kept:

| Records | Default | Minimum |
| --- | --- | --- |
| Notifications (and their Telegram delivery records) | 180 days | 30 |
| News articles and their sentiment | 90 days | 7 |
| Paper decisions that produced no order (hold, skip) | 180 days | 30 |
| Saved research scans | 180 days | 30 |
| Archive sync run history | 180 days | 30 |
| Broker sandbox command history | 180 days | 30 |
| Daily activity reports | 730 days | 90 |

Core removes older records once a day, and **Remove old records now** runs it immediately. Settings are stored in `data_retention` (migration 040).

These are never removed by retention: the paper ledger (fills, positions, pending orders, account resets), strategy revisions and their audit trail, saved backtests (capped at 100), filled or risk-blocked decisions, the audit log and security events (365 days, as before), and saved AI conversations (you delete those).

An optional database quota in GiB raises one `DATABASE_QUOTA_NEAR` notification a day once the database reaches 80% of it. Historical candles are not in MySQL: they live in the AI server's private archive as compressed Parquet, and the Cluster page shows that server's disk.
