# Security review (QF-121)

This review covers the safety rules in `AGENTS.md` and the surfaces added in the December 2026 work (pull requests #35 to #57). It lists what was checked, how, what was found, and what is not covered. Every result below comes from a command or test run during the review, unless it says CI.

## Result

No rule in `AGENTS.md` is broken. One real weakness was found and fixed. The accepted risks and the gaps in what this review can show are listed below.

## What was checked and how

| Rule | Check | Result |
| --- | --- | --- |
| 1. No real-money orders | `scripts/test_safety_rules.py`: broker order endpoints (`/order/place`, `/order/modify`, `/order/cancel`, `placeOrder`, and similar) appear only in `packages/broker-adapters/sandbox.mjs`. That file names only `https://api-sandbox.upstox.com`. Only `apps/api/app.mjs` imports it. `packages/live/readiness.mjs` reports `LOCKED` with `liveExecution: false`. | Pass |
| 2. Paper by default | Same test file: no source file sets `executionAllowed`, `eligibleForLive` or `liveExecution` to true. | Pass |
| 3. The AI never reaches order paths | Same test file: `packages/ai-client` and `packages/ai-conversations` import no broker or order code (only read-only valuation and pure strategy validators). The gateway path allowlist contains no order, broker, trade, position, fund or credential path. | Pass |
| 4. Private services stay private | Same test file: every published port in both compose files is bound to `127.0.0.1`; MySQL and Redis publish nothing; the model service listens on `127.0.0.1:11434` and only the gateway's port 8000 is published; nothing uses host networking; runtime images run as non-root users. | Pass |
| 5. Broker credentials on Core only | Same test file: no Python file under `services/` mentions access tokens, API secrets, `QF_BROKER` or `upstox.com`. | Pass |
| 8. No secrets in Git | Same test file: no tracked `config.env`, `.env`, key, certificate, database, model or `runtime/` file; `.gitignore` covers `runtime/`, `*.pem` and `*.key`; no source file matches common credential patterns. | Pass |

The checks are regression tests. They run with the script tests in CI, so a later change that breaks a rule fails its pull request. Each check was also shown to fail on purpose: with a published port that is not loopback, an order path in an AI client file, and `executionAllowed: true` in a new file. Each of those three violations failed the matching test.

Dependency audit: `npm audit --omit=dev` reported 0 vulnerabilities. The Python audit and the Trivy image scans run only in CI (`security-scan`). They were not run locally.

## Surfaces reviewed

- **News feeds (#55):** the owner can add a feed address, so the fetch is the main server-side request risk.
  - Only public `https` host names on port 443 are allowed, with no user name or password.
  - Private, loopback, link-local, CGNAT and multicast addresses are refused when the connection is made, which also covers DNS that changes between lookups.
  - Redirects are not followed, bodies are capped at 2 MB, and `DOCTYPE` and entity declarations are refused. Feed text is reduced to plain text, and links must be `https`.
  - **Finding, fixed:** the socket timeout restarts with every byte, so a server sending slowly could hold a read open. A 30-second total deadline now ends it, and a test with a slow server covers it.
- **Connection cards (#53):** the probes call only the origins set by the owner in configuration, never an address from a request.
- **Archive range (#57):**
  - Core checks the request strictly against the archive inventory before calling the gateway.
  - The new gateway path is signed, added to both client allowlists, and tested for the unsigned case. Core, not the browser, loads the candles, so a run cannot claim an archive source it did not read.
- **Model paper check (#56):** shadow scoring cannot change a decision. The runner ignores errors from it, and a unit test covers that. A model that was never active can become active only after its check passes.
- **Index and F&O feed (#54):** keys are validated against a fixed list of indices and a numeric contract token pattern. Paper trading still accepts NSE equities only.
- **Pairing rotation (#47):** a gateway test checks that the new key does not appear in the pairing event log.
- **Installer (#52):** `deploy.sh` sets `umask 077`, and `scripts/installer-lib.sh` writes its secret files with mode 600 (read in this review, not exercised).
- **Telegram (#41):** the MySQL integration test asserts the bot token is stored sealed and is absent from the status the API returns. It does not check audit entries or logs (see gaps).
- **User settings (#51):** not re-examined beyond the static checks above.

## Accepted risks

- **FinBERT stack:** `torch` and `transformers` have advisories that do not apply to how the sentiment worker loads one read-only local model. They are listed with reasons in `scripts/security_audit.py` and expire on 31 March 2027. Upgrading is tracked as QF-131.
- **Archive and feed data are not verified.** Archive candles are owner imported, and feeds are third-party text. Both are labeled as such, and neither can place an order.
- **One owner account.** Sign-in uses a password, with optional TOTP that is mandatory once set. Login is limited after repeated failures. There are no other roles.

## What this review does not show

- It is a code and configuration review plus automated checks. It is not a penetration test, and nothing outside the repository (the Instabox account, DNS, the servers' operating systems) was inspected.
- The Python audit, the Trivy scans and the browser tests run in CI only.
- The static checks read source text. They catch the rules above in the ways listed, and they cannot prove the absence of every path that could reach a broker.
- No test asserts that the Telegram bot token is absent from audit entries and logs. It is a candidate for a follow-up test.
- The sentiment worker's model files and the Ollama models are supplied by the owner and were not examined.
