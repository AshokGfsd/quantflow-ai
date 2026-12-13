# Test report

This page says what was run and what happened. Anything not listed here was not run. A passing suite shows the code does what its tests say, with fakes standing in for the broker, the exchange and the language models. It is not evidence about real markets.

## Continuous integration

The workflow "QuantFlow CI" has nine jobs. On the newest completed run (stack head `feature/recovery-tests` before the last fix, run [49072378601](https://github.com/AshokGfsd/quantflow-ai/actions/runs/49072378601)) all nine passed:

| Job | What it runs |
| --- | --- |
| `paper-and-research` | `npm test` and the API security suite |
| `mysql-integration` | Migrations and the paper store on MySQL, exchange calendar, Core model, web build, API integration, the outage test, sandbox adapter, news, Redis sessions |
| `paper-automation-integration` | The paper runner against MySQL |
| `ai-gateway` | Gateway, pairing, untrusted-text, job queue and AI restore tests |
| `deployment-config` | Shell syntax checks, the update policy test, the Python script tests, compose validation, container permission checks |
| `ml-research` | Research and walk-forward tests, then the archive and research worker tests |
| `deployment-smoke` | Builds and starts the stack, runs the Playwright browser tests, rotates the database TLS certificate, and runs an encrypted backup and fresh restore drill |
| `sentiment-contract` | The FinBERT contract tests with a mocked service |
| `security-scan` | `npm audit`, `pip-audit`, and a Trivy scan of the Core and gateway images |

The performance branch (#60) also passed all nine jobs, in [run 49072641607](https://github.com/AshokGfsd/quantflow-ai/actions/runs/49072641607). The later CI fix that adds the AI restore test to the `ai-gateway` job was pushed after that run, so its result is not yet recorded here.

## Run by hand during this work

On a local MySQL 8.0.46 and Node 22, on the perf branch:

| Command | Result |
| --- | --- |
| `npm test` | 324 passed, 0 failed |
| `scripts/benchmark.mjs` with a 300-tree model and the test database | Completed. Figures in `PERFORMANCE_REPORT.md` |

Earlier branches in the stack were run the same way before each PR, and their pull request text lists the commands. Counts for those runs were not kept in one place, so they are not repeated here.

## Not run

- **No browser tests, Python dependency audit, Trivy scan, database TLS rotation or restore drill locally.** They run only in CI.
- **No test on the two real servers.** Nothing was installed on the Instabox machines in this work.
- **No real broker, exchange or Telegram call.** Upstox and Zerodha are tested with fakes. Order calls go only to the broker's sandbox host, and only in the sandbox adapter.
- **No real FinBERT weights, and no Ollama model**, in tests. The FinBERT service is mocked.
- **No penetration test.** `SECURITY_REVIEW.md` lists what the review did and did not cover.
- **Recovery gaps:** Redis outage, whole AI server outage, broker outage, a MySQL kill in the middle of a write, and a killed Core container. See `RECOVERY_TESTS.md`.
- **Load and soak tests.** The benchmark is single-user timing, not a load test.

## How to rerun

```sh
npm ci && npm run build && npm test
python3 -m unittest discover -s scripts -p 'test_*.py'
npm run test:mysql && npm run test:api && npm run test:outage   # needs a disposable MySQL (QF_DB_* variables)
cd services/ai-intelligence && python -m unittest test_pairing test_gateway test_jobqueue test_untrusted test_recovery
```

Use disposable credentials only. Run `test:paper-auto` against a freshly created database.
