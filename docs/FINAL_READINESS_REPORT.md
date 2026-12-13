# Final readiness report

**Verdict: ready for paper trading and research on the owner's own servers after review. Not ready for live trading, and not certified for production use.** Live execution is locked in code and cannot be switched on from the dashboard.

This report states what exists, what was checked, and what was not. It does not describe anything that was not run. Evidence is in `TEST_REPORT.md`, `PERFORMANCE_REPORT.md`, `SECURITY_REVIEW.md` and `RECOVERY_TESTS.md`.

## What is delivered

- Paper account, risk limits, FIFO accounting with charges, pending orders and emergency controls (`RISK_MANAGEMENT.md`, `PAPER_STORAGE.md`).
- Strategy builder, indicators, backtests on supplied or archived candles, automatic paper runner (`STRATEGY_BUILDER.md`, `PAPER_AUTOMATION.md`).
- Upstox live quotes for equities, indices and F&O contracts, read-only (`MARKET_FEED.md`).
- Two-server design with signed requests, pairing, key rotation and an audit log (`ARCHITECTURE.md`, `SERVER_PAIRING.md`).
- Language model management, a LightGBM research pipeline with a paper check before first use, and FinBERT sentiment through a worker (`AI_MODELS.md`).
- News feeds from NSE, BSE and SEBI, with Tamil support and relevance ranking (`NEWS_FEEDS.md`).
- Encrypted backups, restore drills, retention and health records (`BACKUP_RESTORE.md`, `DATABASE.md`).
- Reference pages: API, database, troubleshooting and compliance (`API_REFERENCE.md`, `TROUBLESHOOTING.md`, `COMPLIANCE.md`).

## What was checked

- CI ran nine jobs, all green on the newest runs recorded in `TEST_REPORT.md`.
- Fifteen static checks guard the main safety rules: order calls only in the sandbox adapter, live trading locked, no AI path to brokers, no secrets in the repository, loopback-only ports, non-root containers (`SECURITY_REVIEW.md`).
- A real MySQL outage and recovery test (`RECOVERY_TESTS.md`).
- Timing of the core operations against the plan's budgets, all inside them on a development machine (`PERFORMANCE_REPORT.md`).

## What was not checked

| Area | State |
| --- | --- |
| The two real servers | Nothing in this work was installed on or measured on them. |
| Real broker and exchange | Fakes only. No real order of any kind was placed. |
| Live trading | Not built. Needs the owner's authorization workflow, static IP, account permissions and compliance review (`LIVE_TRADING.md`). |
| Model quality | No language, LightGBM or FinBERT model was shown to be accurate on real data. FinBERT weights were not available. |
| Penetration test | None. |
| Recovery | Redis, whole AI server, broker outage, kill during a write and Core container kill have no test. |
| Latency | Event propagation, feed, server-to-server, broker and exchange latency not measured. |
| Dashboard set | The plan's full page list is not complete (`STATUS.md`). |
| Python pinning | Transitive Python dependencies and image digests are not pinned. |
| Short selling | Not simulated. It needs the owner's margin and intraday rules. |

## Decisions waiting for the owner

Tracker items marked Needs decision: QF-067, QF-074, QF-079, QF-082 and QF-097. QF-114 (live trading) is Blocked by design.

## How the work is delivered

Every change is a pull request in a stack, each based on the one before it, from #31 to the newest. Nothing has been merged. Merge them in order, and let CI run on each. The pull request text lists the checks run for each change.

## Before first use on the servers

1. Review and merge the pull requests in order.
2. Install the AI server, then Core (`INSTALLATION.md`). Pair them (`SERVER_PAIRING.md`).
3. Run `bash deploy.sh verify-core` and `verify-ai`.
4. Run `scripts/benchmark.mjs` on Core and keep the result.
5. Do a restore drill from a backup before putting data in (`BACKUP_RESTORE.md`).
6. Revoke the Instabox key that was pasted into an earlier chat, and create a new one.
