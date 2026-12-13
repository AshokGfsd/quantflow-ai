# Working on QuantFlow AI

Guidance for anyone changing this repository, including automated coding agents. Read it before your first change and follow it in every pull request.

QuantFlow AI is a private research and paper-trading terminal for Indian markets. It runs on two servers: **Trading Core** (dashboard, API, MySQL, Redis, broker connections, paper trading) and **AI Intelligence** (Ollama, the signed FastAPI gateway, research and sentiment workers). They talk over public HTTPS with signed requests.

## Safety rules (never break these)

1. **No real-money orders.** Nothing in this repository may place, modify or cancel a live broker order. Live trading stays locked (`packages/live/readiness.mjs` always reports `LOCKED` and its live-adapter check always fails). Work that would route a real order is marked Blocked in the tracker, not built.
2. **Paper by default.** Every strategy, automation, scanner signal and model output acts on paper accounts only. Broker sandbox calls go through `packages/broker-adapters/sandbox.mjs` and its compliance gate.
3. **The AI never reaches order paths.** LLM and ML output is advice or a draft. It must never call an order API, approve a trade, promote a model, or change risk limits. Responses that carry `executionAllowed` must keep it `false`.
4. **Private services stay private.** Never publish MySQL, Redis or Ollama ports, and keep the Core and AI gateway ports bound to `127.0.0.1` behind the owner's HTTPS proxy.
5. **Broker credentials live on Core only**, sealed with `QF_BROKER_ENCRYPTION_KEY`. Never send them to the AI server, a log, a notification or an export.
6. **No fake functionality.** Do not ship buttons, metrics or statuses that pretend to work. If something needs data or access we do not have, say so in the UI and the docs.
7. **Report only what you ran.** Never claim tests, benchmarks or recovery drills passed unless you ran them and can point to the output or the CI run.
8. **No secrets in Git.** `runtime/`, `config.env`, keys, certificates, model files and databases are ignored. `.env.example` documents every setting with empty secret values.

## Repository layout

| Path | What lives there |
| --- | --- |
| `apps/api` | Express 5 API (`app.mjs` routes, `server.mjs` wiring). |
| `apps/web/src` | React dashboard built with Vite. Pages may import browser-safe modules from `packages/`. |
| `packages/*` | Core logic as plain ES modules: paper engine and store, strategies, backtests, broker adapters, market data, automation, compliance, security, AI client. |
| `services/ai-intelligence` | FastAPI gateway on the AI server (pairing, HMAC signing, model control, job queue). |
| `services/*` (others) | Research worker (DuckDB/Parquet, LightGBM), FinBERT sentiment worker, ML engine, historical archive. |
| `database/migrations` | Numbered MySQL migrations. |
| `infrastructure` | Dockerfiles and MySQL init scripts. |
| `scripts` | Update, backup, restore, TLS rotation, host verification, security audit and their tests. The installer is `deploy.sh` at the root. |
| `tests/browser.spec.mjs` | Playwright regression run against a real deployment in CI. |
| `docs` | One page per feature, plus `STATUS.md` for evidence and remaining work. |

## Commands

```sh
npm ci --ignore-scripts          # install (Node.js 22.18 or newer)
npm test                         # unit tests: packages/*/*.test.mjs and apps/web/src/*.test.mjs
node --experimental-strip-types --test apps/api/security.integration.mjs   # API security tests
npm run build                    # dashboard build
node --check tests/browser.spec.mjs                                      # syntax check before pushing browser test edits
python3 -m unittest discover -s scripts -p 'test_*.py'                     # script tests
```

Gateway tests: `cd services/ai-intelligence && pip install -r requirements.txt && python -m unittest -v test_gateway.py test_pairing.py test_untrusted.py test_jobqueue.py`.

MySQL, Redis, Docker image, deployment and browser suites need services that CI starts; see `.github/workflows/ci.yml`. Every pull request must pass all CI jobs, including `security-scan` (npm audit, pip-audit through `scripts/security_audit.py`, and Trivy on the Core and AI gateway images built from the commit).

## Conventions

- **JavaScript:** ES modules (`.mjs`), no build step outside the dashboard, no new runtime dependency without a reason in the pull request.
- **Migrations:** add a new numbered file in `database/migrations` and append its name to `migrationNames` in `packages/paper-store/migrate.mjs`. Never edit an applied migration; checksums are verified. The runtime database user can only read and write rows.
- **API routes:** every non-GET request must come from the dashboard origin with a JSON body, or the security middleware rejects it. Validate input with `fields()` and explicit checks. Only errors starting with `Invalid ` (and the few prefixes in `safeError`) reach the user; anything else becomes a generic error.
- **AI gateway paths:** a new gateway path must be added to both client allowlists, `signAIRequest` in `packages/ai-client/index.mjs` and `request()` in `packages/ai-client/remote.mjs`, and covered by a gateway test.
- **Audit:** state-changing API calls are recorded by the audit middleware. Security events (sign-in, rejected origin or session, webhook rejection) use the `SECURITY_KINDS` in `packages/security/audit.mjs`.
- **Market hours:** use `packages/automation/modes.mjs` and the NSE calendar for session checks. Heavy jobs (training) run outside 09:15–15:30 IST unless the owner overrides.
- **Docs:** update or add the matching page in `docs/` with each feature, and link new pages from the README or `STATUS.md` when they matter to operators.
- **Tests:** add or update tests with every change. In the browser test, target elements by role and accessible name rather than position, and keep regular expressions anchored when text may repeat.

## Branches, commits and pull requests

- One task per branch and pull request, named `feature/<short-name>` or `fix/<short-name>`. Stack a branch on another open one only when it depends on it, and say so in the pull request.
- Commit messages: an imperative subject of at most 72 characters, a blank line, then what changed and why. Do not add tool or assistant attribution lines.
- Pull request description: summary, the tracker task (QF-xxx), tests run with their results, and any follow-up. Never merge your own pull request; the owner reviews and merges.
- Before each commit, remove build output and caches: `rm -rf apps/web/dist` and `find services -name __pycache__ -exec rm -rf {} +`.

## Configuration

Settings are documented in `.env.example`. `deploy.sh` generates `runtime/core/config.env` and `runtime/ai/config.env` on install. A new setting must be added to the compose file, `.env.example` and, if generated, `deploy.sh`; `scripts/test_env_example.py` fails when they drift apart.
