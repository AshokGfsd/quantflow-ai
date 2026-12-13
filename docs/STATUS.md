# Implementation evidence and remaining acceptance gates

This is a paper/research development terminal. The uploaded master plan is not fully complete.

## Evidence

The following checkpoints completed successfully in GitHub Actions (including the configured jobs present at each checkpoint):

| Checkpoint | Evidence |
| --- | --- |
| Transactional paper risk and historical scanner | [48296607562](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48296607562) |
| Offline LightGBM training/artifact tests | [48296826832](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48296826832) |
| Browser smoke and encrypted backup/restore | [48297217838](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48297217838) |
| Upstox LTPC monitoring | [48297708399](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48297708399) |
| Sandbox journal and news ingestion | [48298457050](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48298457050) |
| AI lifecycle and strategy generation | [48299184516](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48299184516) |

Automation and report API integration were added at afad4afa18d864bcc5f6c0677046362aefa1f1ff; see [run 48299769676](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48299769676) for its actual result. Always check the latest commit's CI before installing.

Additional successfully completed CI checkpoints:

| Checkpoint | Evidence |
| --- | --- |
| Telegram delivery and offline sentiment contract | [48301148829](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48301148829) |
| Sentiment article binding and report import | [48304078343](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48304078343) |
| FIFO accounting and daily realized-loss guard | [48304417674](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48304417674) |
| Walk-forward research and model registry | [48304686671](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48304686671) |
| Guarded automatic paper execution and migration fix | [48305896157](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48305896157) |
| Locked npm dependency audit | [48306302236](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48306302236) |
| TOTP and persistent authentication throttling | [48306583373](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48306583373) |
| Controlled update policy | [48306891090](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48306891090) |

Backtest reporting and portfolio/journal commits passed seven of eight configured jobs but exposed mobile overflow in browser smoke ([48307370201](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48307370201), [48307783570](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48307783570)). The subsequent responsive layout fix and expanded saved-backtest browser regression passed all eight jobs in [48308368635](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48308368635). Additional changes restore initial capital on saved-run load and add revisioned watchlists and authorized instrument search; consult the latest CI before installation. A successful older run does not certify a newer commit.

## December 9 continuation

- [48309080010](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48309080010): all jobs passed for authorized search and watchlists.
- [48315291760](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48315291760): all jobs passed for expanded technical indicators and nine educational templates.
- [48315613815](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48315613815): all jobs passed for durable paper fee accounting, exact FIFO partial disposal and risk validation.
- [48315930658](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48315930658): basket execution (up to five instruments) passed its dedicated MySQL integration test; see the run for full results.
- Read-only contextual AI research added in 33d298c; the first CI run exposed a missing signer allowlist entry. The following commit fixes it and adds a signer regression test. Verify the latest CI result before installing.

## December 10 continuation

- [48438225981](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48438225981): all eight main CI jobs passed for explicitly armed automatic pending matching.
- [48438525183](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48438525183): all eight main CI jobs passed for shared-capital portfolio backtests. The separately attempted archive workflow was rejected before jobs started.
- [48439073664](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48439073664): all eight jobs passed including the actual DuckDB/Parquet regression and explicitly selected chat fallback. Archive tests now run in the established ML suite.
- [48439562933](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48439562933): all eight jobs passed with the signed archive synchronization code and private worker contract tests.
- [48439941704](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48439941704): all eight jobs passed with actual synthetic archived-data training and persisted job state.
- [48440314677](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48440314677): all eight jobs passed including the mocked FinBERT service contract and sentiment runner. Real weights/image and external providers remain unverified.
- Independent per-instrument strategy assignments and durable completed-close protection are implemented in subsequent commits; the first integration run exposed a stale test assertion expecting two fills from one strategy. The latest test explicitly requires one per distinct strategy plus a target exit. Check latest CI before installation.

## Additional December 10 checkpoints

- [48441519083](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48441519083): all eight CI jobs passed, including independent assignments, durable protective exits and completed-candle signal expiry.
- [48442122481](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48442122481): all eight jobs passed with AI pairing backup verification and fresh-instance restoration validation.
- [48442301891](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48442301891): all eight jobs passed with real synthetic-data drift and raw probability reliability evaluation.
- [48442534563](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48442534563): all eight jobs passed with scheduled private archive synchronization.
- [48442818089](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48442818089): all eight jobs passed with real DuckDB backup/restore regression and strict research-volume manifest validation.
- [48442965263](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48442965263): all eight jobs passed with archive scheduler disarm race prevention and durable MySQL daily claim integration.
- Read-only market depth/option chain snapshots and validation-fitted calibration added in later commits. Initial market snapshot test fixture had a future timestamp relative to CI; an injected test clock fixes this without weakening freshness validation. Consult latest CI before deployment.

## Latest continuation

- [48443515546](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48443515546): all eight CI jobs passed for market snapshots and chronological calibration.
- Opt-in hourly candidate-only rolling-window retraining is implemented; new regression includes a real second LightGBM training run after 100 newly archived candles. All eight jobs passed at [48444696902](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48444696902).
- Terminal shell redesign introduces grouped searchable navigation, three appearance themes, read-only measured service status and workspace remount on expired or revoked sessions. Browser regression covers navigation, theme preference, real session revocation and draft clearing; consult latest CI.

- [48445676125](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48445676125): all eight CI jobs passed with terminal redesign, session-scoped requests and private API header controls.
- Deployed Core startup checks exact migration history and persistent Redis configuration; separate dependency readiness and container privilege restrictions added. Check latest CI before installation.

- [48447583396](https://github.com/AshokGfsd/quantflow-ai/actions/runs/48447583396): all eight CI jobs passed with AI gateway request boundaries and two-host local/HTTPS readiness checks.
- Controlled MySQL CA/server certificate rotation now requires an encrypted backup and explicit maintenance confirmation, preserves the database volume and rechecks Core readiness. Latest CI includes a real Docker rotation and ledger verification drill; check the result before using.

## Implemented and tested boundaries

The CI suites exercise simulation, schema validation, mocked external provider contracts, MySQL transactions/migrations, Redis sessions, AI gateway authentication and pairing, offline ML training on synthetic fixtures, Docker builds, browser deployment and restore drills. None of these is evidence that a real brokerage account, market-data entitlement, actual Ollama model, Instabox public endpoint or two-host link has been verified.

## Incomplete or unverified

- No real-money execution adapter or authorization workflow capable of arming live orders; all live execution remains locked. Static outbound IP, account permissions, broker/exchange compliance, reconciliation and explicit authorization must be verified before any live deployment.
- The actual two Instabox machines, public HTTPS proxy and model performance have not been tested. Installer requires preinstalled Docker. Explicit commit-pinned forward updates and encrypted backups exist; unattended rollback remains incomplete; controlled database TLS rotation is implemented and under verification. AI pairing and offline research archive recovery code and regression tests exist; full encrypted two-host restore drill is unverified.
- Manual simulated fills and explicitly armed independent strategy assignments (1–5 instruments) exist. FIFO accounting with configured simulation fees, realized-loss gates and fresh-quote mark-to-market exist. MACD, Bollinger bands, VWAP, ATR, momentum and Supertrend are implemented. Read-only market depth and option chain use authorized broker snapshots. Full exchange calendar, exchange-realistic pending/partial/stop-order matching, remaining strategy templates and exchange-specific statutory costs, daily marked-loss guards and scalable ledger archival are incomplete. Historical scanner results alone are non-executable.
- Offline walk-forward evaluation and explicit research-only model promotion exist. A signed read-only contextual assistant uses bounded paper portfolio, quote, decision and backtest snapshots, with explicit per-request consent; actual model accuracy is unverified. Private archived-data ML job UI and reviewed inference now exist. Post-training drift/reliability monitoring and separate chronological calibration are implemented. Opt-in hourly rolling-window candidate retraining exists; it requires fresh archived data and never promotes automatically. Real-market validation and actual model benchmarks remain incomplete.
- Offline FinBERT classifier/report exchange and optional Telegram delivery exist. Optional signed automatic sentiment processing now exists; actual FinBERT weights/image, provider data and external Telegram delivery have not been verified.
- The full requested dashboard/page set, multi-agent workflow, image digest and Python transitive pinning, final least-privilege/security audit and performance certification are incomplete. npm lockfile and audit exist. Implementation uses React/JS/CSS, Express, direct mysql2, Redis sessions and internal scheduling rather than the requested complete TypeScript/shadcn/Tailwind/Knex/BullMQ/Socket.io architecture; DuckDB/Parquet persistence and bounded signed transfer exist; weekday scheduled synchronization and offline research backup/restore exist. Full retention policy, actual paired-host transfer and recovery verification remain incomplete.

## Owner actions and installation

See [installation](INSTALLATION.md), [pairing](AI_PAIRING.md), [broker setup](BROKER_SETUP.md), [automation](AUTOMATION.md) and [backup/restore](BACKUP_RESTORE.md). Use the dashboard to create a virtual account and configure risk limits. Run tests with disposable credentials only. Never use production tokens in test fixtures. No real-money orders were placed in development.

## AI inference compatibility

The deployed host returned a valid Ollama Qwen3.5:4b answer in 5.02 seconds with `think:false`. The gateway previously omitted this option. The gateway now sends it for Qwen3.5 chat, context chat, benchmark and JSON strategy generation, including selected fallback attempts. Other model families are unchanged. Safe diagnostic warnings report only fixed operation paths, error categories and HTTP status, never prompts, signatures or provider response bodies. Mocked regression added; this is a compatibility fix, not a confirmed diagnosis of the original forwarded request. Real signed browser retest is required. Previous all-page UI checkpoint 2530ca7 passed all eight CI jobs (48458210902).

## Restrictive-checkout deployment fix

The user's actual AI host failed after updating to 96b5230 with `PermissionError: [Errno 13] Permission denied: '/app/gateway.py'`. The update script uses `umask 077`, which is appropriate for private backup/configuration files but can create owner-only source files on checkout. Python runtime Dockerfiles now set copied application source modes to 0644 explicitly; the Core build normalizes read/traverse access in its application tree before the final non-root stage. Existing private state directories, secrets, data volumes, runtime users, capability restrictions and read-only root filesystems remain unchanged. The deployment-config job reproduces restrictive source modes, builds both base images and checks non-root source access/import. Optional worker image builds and actual host recovery remain unverified. Do not chmod runtime, secrets or backup directories.

## Recovery and outage tests

[RECOVERY_TESTS.md](RECOVERY_TESTS.md) lists what is tested and what is not. Merged: Redis restart at the session layer (#64). Open for approval: Redis through the whole API (#65), AI-server and broker outage, mid-order MySQL loss and container crash recovery (#67). See [HANDOFF.md](HANDOFF.md) for the current open pull requests and what needs the owner.

## Upstox integration audit

[UPSTOX_AUDIT.md](UPSTOX_AUDIT.md) (PR #69, merged; the optional pasted access token is PR #70) compares the integration with the official Upstox documentation. Our endpoints, parameters, encoding and token exchange match. The live login is not verified: Upstox still answers `UDAPI100068` for the saved key and redirect URL.

## Security review

[SECURITY_REVIEW.md](SECURITY_REVIEW.md) records the final security review (QF-121): the checks run, the finding that was fixed, accepted risks, and what the review cannot show.

## Reference pages

[Architecture](ARCHITECTURE.md), [server pairing](SERVER_PAIRING.md), [AI models](AI_MODELS.md), [risk management](RISK_MANAGEMENT.md), [API reference](API_REFERENCE.md), [database](DATABASE.md), [troubleshooting](TROUBLESHOOTING.md), [test report](TEST_REPORT.md), [performance report](PERFORMANCE_REPORT.md) and the [final readiness report](FINAL_READINESS_REPORT.md).
