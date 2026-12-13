# QuantFlow AI

Private research and paper-trading terminal. This is an integrated development release, **not a certified production live-trading system**. Real-money execution is unavailable.

## Development deployment

Use the private repository on each Debian/Linux server with Docker Engine, Docker Compose v2 and OpenSSL installed:

```sh
git clone https://github.com/AshokGfsd/quantflow-ai.git
cd quantflow-ai
bash deploy.sh
```

Select Trading Core on server 1 and AI Intelligence on server 2. The installer keeps database and model services private and binds the gateway ports to loopback. Configure and verify HTTPS forwarding through your hosting provider before public exposure. Do not expose MySQL, Redis or Ollama.

See [installation](docs/INSTALLATION.md), [secure AI pairing](docs/AI_PAIRING.md), [broker setup](docs/BROKER_SETUP.md) and [encrypted backup/restore](docs/BACKUP_RESTORE.md). Every setting the installer writes is explained in [`.env.example`](.env.example). Before changing code, read [AGENTS.md](AGENTS.md) for the safety rules, commands and conventions.

## Implemented scope

- React terminal, authenticated Express API, Redis sessions, TLS MySQL and persisted simulated accounts/orders.
- Versioned strategy drafts, visual builder, expanded causal indicators and nine educational templates, deterministic backtesting, historical scanning and paper-entry risk limits.
- Read-only broker OAuth, authorized historical data, Upstox LTPC quote monitoring, instrument search and persistent revisioned watchlists; broker access requires user credentials and entitlement verification.
- Separate Upstox sandbox command journal and private authorized news ingestion.
- FastAPI/Ollama pairing, signed requests, model inventory, load/unload, four-probe model benchmark (speed, JSON, Tamil, arithmetic), schema-validated AI strategy draft generation and explicit read-only research context and optional selected model fallback.
- Offline LightGBM research with chronological train/validation/test partitions and artifact integrity checks, compared against XGBoost on the same splits.
- Reconciled FIFO positions, configurable simulation fees and realized P&L, fresh-quote portfolio valuation, trade/decision journal and export.
- Saved reproducible backtest reports, equity/drawdown charts and expanded performance metrics, with optional [NSE statutory charges](docs/TRANSACTION_COSTS.md) (STT, exchange, SEBI, stamp duty, GST) plus your brokerage plan.
- Explicitly armed, independent strategy assignments across up to five instruments, optional completed-close protection, and explicitly armed pending-order matching with completed-candle signals, fresh observed quotes and transaction-level risk gates; restart requires manual rearm.
- Optional private research worker with DuckDB/Parquet, signed broker-history sync, durable LightGBM training, reviewed promotion and inference; optional separately provisioned FinBERT worker with consented automatic processing; Telegram notifications.
- Daily paper activity reporting, in-app notifications, optional TOTP, persistent login throttling and readiness checks.
- Docker configuration, installer, encrypted backups, fresh-instance restore drill, controlled commit-pinned updates and browser regression tests. See [updates](docs/UPDATES.md), [paper automation](docs/PAPER_AUTOMATION.md) and [portfolio journal](docs/PORTFOLIO_JOURNAL.md).

## Verification

Node.js 22.18+ for local development. Install dependencies, then run `npm test`. Database, Redis, Python, Docker and browser suites are defined in [CI](.github/workflows/ci.yml). See [evidence and remaining work](docs/STATUS.md). Broker and Ollama integration tests use simulated provider responses. LightGBM CI training uses synthetic fixtures; no real-market performance or server benchmark is asserted.

No order is routed to a live broker. A strategy or model output cannot authorize one.

### Additional research and recovery capabilities

- [Scheduled private historical synchronization](docs/ARCHIVE_SCHEDULE.md) and [read-only market depth / option chain](docs/MARKET_SNAPSHOTS.md).
- [Emergency controls](docs/EMERGENCY_CONTROLS.md): stop new entries, pause strategies, cancel pending orders, close selected positions or exit all, each reported item by item.
- [Notifications](docs/NOTIFICATIONS.md): broker login, AI server, price feed, risk limit, rejected order, reconciliation, training, storage and failed-update alerts, in-app and on Telegram.
- [Saved AI conversations](docs/AI_CONVERSATIONS.md): optional, kept on the Trading Core only, reopen and delete.
- [NSE trading calendar](docs/MARKET_CALENDAR.md): verified 2026 holidays from NSE circulars plus Upstox holiday sync; automated paper activity runs only on verified trading days.
- [Post-training monitoring and validation calibration](docs/ML_MONITORING.md), with no automatic promotion or live execution.
- [AI pairing restore](docs/AI_RECOVERY.md) and [offline research data recovery](docs/RESEARCH_RECOVERY.md). Check latest CI and perform actual host recovery drills before relying on these scripts.
- [Handoff](docs/HANDOFF.md) (current state, open pull requests, what needs the owner) and [open decisions](docs/DECISIONS.md).
