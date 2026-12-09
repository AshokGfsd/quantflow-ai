# QuantFlow AI

Initial development checkpoint: pure TypeScript paper-only equity ledger. This is not a deployable trading application. No broker APIs, live execution, credentials, data feeds, database, frontend, or AI server are present.

## Run tests

Node.js 22.16+:
```sh
node --experimental-strip-types --test packages/paper-engine/index.test.mjs
```

## Current boundaries

Money is bigint paise. Quantity is whole shares. A supplied quote is checked for instrument identity and freshness, but is not an authenticated feed. Simulated fills use the supplied quote without fees or slippage. Caller must serialize execution and maintain durable account state; the module is in-memory only, and its duplicate detection is not durable. Do not expose this library directly to untrusted requests. This is not suitable for real-money orders.

## Development checklist

- [x] Repository inspection and initial paper ledger tests.
- [ ] Transactional database, durable order intents and concurrency controls.
- [ ] Market feeds, validated strategy DSL and backtesting.
- [ ] Authentication, frontend, deployment and secure server pairing.
- [ ] AI gateway, model manager and evaluated ML inference.
- [ ] Official broker integrations, sandbox and compliance validation.
- [ ] Integrated security review and two-server acceptance tests.

The live execution gate remains closed. No financial credentials should be committed.
