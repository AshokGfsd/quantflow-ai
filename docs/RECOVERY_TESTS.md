# Restart and outage recovery tests (QF-122)

This page lists which restart and outage cases have an automated test, where it runs, and what it asserts. A case with no test is listed as a gap. Nothing here was run on the two production servers.

## Covered

| Case | Test | Runs in CI | What it asserts |
| --- | --- | --- | --- |
| **MySQL unreachable, then back** | `apps/api/outage.integration.mjs` (`npm run test:outage`) | Yes, in the MySQL job | A TCP proxy between Core and MySQL is cut and restored while Core keeps running. During the cut, `/api/ready` answers 503 within its deadline with no dependency detail, `/api/health` stays 200, and a data request fails with a generic 503 and no connection detail. After the proxy returns, readiness and data requests recover without restarting Core, the session still works, and the paper account (id and cash balance) is exactly as before. |
| **Redis unreachable, then back** | `apps/api/redis-outage.integration.mjs` (`npm run test:redis-outage`) | Yes, in the MySQL job | Starts its own Redis and kills it. While it is down a session check, a new session and the failed-sign-in counter all fail, so sign-in is refused and never unthrottled. After it returns the client reconnects on its own and new sessions work. Its data is not kept on disk in the test, so the old session is gone and the owner signs in again. |
| **Redis unreachable, whole API** | `apps/api/redis-api-outage.integration.mjs` (`npm run test:redis-api-outage`) | Yes, in the MySQL job | The API runs with Redis sessions and a Redis that is killed and started again. Readiness returns 503 within its deadline with no detail, liveness stays 200, an existing session and a new sign-in are both refused (no 200, no cookie, no connection detail in the answer), and after Redis returns readiness recovers, the old session is gone and a new sign-in works. |
| Paper automation after a Core restart | `packages/automation/paper-runner.integration.mjs` | Yes | A new runner reports `requiresRearm`, does not rearm itself, and does not duplicate fills. |
| Archive synchronisation after a restart | same file, and `packages/automation/archive-scheduler.test.mjs` | Yes | Daily claims persist, so repeated or restarted attempts do not transfer twice, and a restart needs approval again. |
| Pending order matching after a restart | `packages/automation/pending-matcher.test.mjs` | Yes | No duplicate observation, no automatic rearm. |
| Candidate retraining after a restart | `packages/automation/candidate-runner.test.mjs` | Yes | Checks run one at a time, restart leaves it disarmed, and there is no promotion route. |
| Core model after a restart | `packages/ml/core-model.integration.mjs` | Yes | The approved model is stored byte for byte and scores the same after a new store is created. |
| Paper balances and retries | `packages/paper-store/mysql.integration.mjs` | Yes | Exact balances, durable fills, and a retried order does not fill twice. |
| Market feed lost during a session | `packages/automation/watchers.test.mjs` | Yes | A feed failure alerts only in session with subscriptions, and a reconnecting feed gets a minute to recover. |
| Scheduled jobs across market close | `packages/automation/schedule.test.mjs` | Yes | Close reconciles and summarises, and the morning job restarts the feed. |
| AI server restore from backup | `services/ai-intelligence/test_recovery.py` | Yes | A restore clears the pairing key, code and nonces and keeps the configuration, and it refuses archives with extra members, path escapes or symlinks. |
| Core backup and restore, TLS rotation | `scripts/ci-deployment-smoke.sh` and the deployment-smoke job | Yes | A backup drill and a certificate rotation on a real Docker deployment. |

## Gaps

- **AI server outage as a whole.** The AI client's failure handling is unit tested, and the control centre blocks start when the AI check fails. No test stops a real gateway under a running Core.
- **Broker or Upstox outage.** Broker calls and the feed are tested with fakes only.
- **Power loss or a killed MySQL process.** The MySQL outage test cuts the network connection. It does not kill MySQL during a write. Writes that matter use transactions, and the MySQL suite checks they commit or roll back as a unit.
- **Core container killed and restarted.** The deployment-smoke job restarts services through the update path, but not in the middle of an automation session.

These gaps stay open until they have tests.
