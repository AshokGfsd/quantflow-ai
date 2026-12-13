# Handoff

Where the project stands for the next person (or session) to pick up. Evidence for every claim is in CI; check the latest run before relying on it.

## State of `main`

Everything through the RangeMap signals (#63) and the Redis restart test (#64) is merged. The paper and research system runs on two servers over public HTTPS. Live trading is locked and no order is routed to a live broker.

## Open pull requests (not merged; each needs the owner's approval)

| PR | What it adds | CI |
| --- | --- | --- |
| #65 | Redis outage through the whole API: readiness 503, sessions refused, recovery without restart | all jobs passed |
| #66 | Clear 503 when the research or sentiment worker is not running, with the command to enable it | all jobs passed |
| #67 | AI-server outage, broker outage, MySQL lost mid-order, and Core/MySQL container crash tests (stacked on #65) | all jobs passed after the crash test was fixed to kill the process directly |
| #69 | Upstox audit and the Authorize check for `UDAPI100068` | merged, CI green |
| #70 | Optional pasted Upstox access token (checked, sealed, 03:30 IST expiry) | see the PR |
| #68 | Corporate-action jump warning in backtests, Upstox MCP card text, `DECISIONS.md` | see the PR |

Merge #65 before #67.

## What needs the owner

0. **Upstox app settings (two values):** (a) redirect URL, (b) notifier webhook URL. The Access Token Request check returned `UDAPI1123` (notifier URL not set) rather than the invalid-key code, so the key and secret are probably fine. In the Upstox console, on the app whose key starts `6b0e`, set the Redirect URL to the callback below and the Notifier webhook URL to the one shown on Connections under Automatic Upstox login (already created), then click Request login now.

   Earlier note on **`UDAPI100068`:** the saved key is now a 36-character value and our request matches the official documentation, but Upstox still refuses the key and redirect URL as a pair (reproduced from the server). In the Upstox developer console, open the app that owns the saved key (starts `6b0e`) and register exactly `https://4000-agrf3ejdynnfk2agjd45ouh65y.instabox.tech/api/brokers/upstox/callback`. Details in [UPSTOX_AUDIT.md](UPSTOX_AUDIT.md) (on PR #69).
1. On the AI server run `./deploy.sh research-enable` so ML Research stops answering 503 (the worker is an opt-in profile). It cannot be confirmed from here.
2. Revoke the Instabox key that was pasted into an earlier chat.
3. Turn on the sign-in authenticator code, connect Upstox, set up Telegram.
4. Decide short selling (QF-082) and the optional update service (QF-067); see [DECISIONS.md](DECISIONS.md).
5. QF-131 (real FinBERT weights) is blocked: the build environment cannot reach huggingface.co. Either allow that host for the session, or download the weights on the AI server and run the check there. A hash cannot be pinned without fetching the file.

## Not done, and why

- RangeMap as ML features, and as chat-model knowledge: designed, not built. Needs an optional feature-schema extension that keeps existing models loading, plus a retrain and a paper check.
- RangeMap is not compared with TradingView and not backtested on real data. Supply/demand zones, previous-day ranges, volume filters and drawings are not ported.
- Recovery gaps listed in [RECOVERY_TESTS.md](RECOVERY_TESTS.md): MySQL killed from the server side during a write, Core killed while automation is armed, Redis persistence, hung-connection timeouts, and drills on the real servers.
- Live trading, short selling and corporate-action feeds stay out until decided.

## How to verify

`npm test`, then the integration suites in CI (`mysql-integration`, `deployment-smoke` and the rest). Docker-dependent steps only run in CI.
