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

## Implemented and tested boundaries

The CI suites exercise simulation, schema validation, mocked external provider contracts, MySQL transactions/migrations, Redis sessions, AI gateway authentication and pairing, offline ML training on synthetic fixtures, Docker builds, browser deployment and restore drills. None of these is evidence that a real brokerage account, market-data entitlement, actual Ollama model, Instabox public endpoint or two-host link has been verified.

## Incomplete or unverified

- No real-money execution adapter or authorization workflow capable of arming live orders; all live execution remains locked. Static outbound IP, account permissions, broker/exchange compliance, reconciliation and explicit authorization must be verified before any live deployment.
- The actual two Instabox machines, public HTTPS proxy and model performance have not been tested. Installer requires preinstalled Docker. Automatic update/rollback and certificate rotation are incomplete.
- Paper fills use manual simulated prices; historical scanner results are non-executable. Autonomous strategy execution, provider-specific full OHLCV normalization, market-session calendar, portfolio mark-to-market, full technical indicators and exchange-specific fees/risk controls are incomplete.
- ML uses offline research; real-market out-of-sample and walk-forward evaluation, model promotion, continuous learning, UI training jobs and actual model benchmarks remain incomplete.
- News ingestion is available; FinBERT sentiment analysis and Telegram delivery are not implemented. The report scheduler is calendar-day activity reporting, not a market automation schedule.
- The full requested dashboard/page set, multi-agent workflow, dependency lockfiles/image digest pinning, final least-privilege/security audit and performance certification are incomplete.

## Owner actions and installation

See [installation](INSTALLATION.md), [pairing](AI_PAIRING.md), [broker setup](BROKER_SETUP.md), [automation](AUTOMATION.md) and [backup/restore](BACKUP_RESTORE.md). Use the dashboard to create a virtual account and configure risk limits. Run tests with disposable credentials only. Never use production tokens in test fixtures. No real-money orders were placed in development.
