# Durable paper execution

MySQL 8.4/InnoDB stores account limits, cash, positions and immutable-by-application fill records. Each execution locks the account row, checks the account-scoped order ID, validates the quote against the stored limits, and writes all changes in one transaction. A duplicate with the same order intent returns the existing receipt; reuse for a different intent is rejected. If commit outcome is unknown, retry only the same order ID and intent. No broker calls exist.

Configure QF_DB_HOST, QF_DB_PORT, QF_DB_USER, QF_DB_PASSWORD, QF_DB_NAME in the environment. Use a private database and never expose MySQL publicly. Run npm install --ignore-scripts and npm run test:mysql against a dedicated disposable MySQL 8.4 test database only; tests create records. CI starts a disposable service. Migration is additive/idempotent for the initial schema but does not implement a migration history or upgrade orchestration. Production must use a separate migration identity, least-privilege runtime identity and tested backups.

Direct mysql2 is used for this critical transaction path (rather than Knex) with bound parameters and exact integer strings. Dependencies need lockfile generation and audit in an environment with registry access. No Redis coordination is necessary for account serialization, and Redis is not yet implemented.

This remains a paper-only library with caller-supplied quotes (trusted internal caller only). No authenticated feed, fees, slippage, API, full portfolio limits, immutable database permissions or production recovery drills yet. Never connect a real account to this store.
