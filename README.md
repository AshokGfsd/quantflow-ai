# QuantFlow AI

Private personal trading research project. Current development state: tested isolated modules, not a production terminal.

## Test

Node.js 22.16 or newer:
```sh
npm test
```

## Available modules

- `packages/paper-engine`: in-memory cash equity simulator with exact integer paise, order rejection and risk limits.
- `packages/strategy-engine`: validated condition DSL, SMA/EMA/RSI, long-only single-instrument backtesting with next-bar open execution, configurable fees/slippage and equity curve.
- `packages/market-data`: normalized per-instrument contiguous-sequence trade event validation and OHLCV aggregation. Requires authenticated upstream data, a provider-specific normalizer, session-aware candle alignment and explicit resynchronization by the caller. No broker feed implementation.
- `scripts/backtest.mjs`: offline research CLI. See [research documentation](docs/RESEARCH.md).

## Boundaries

No broker order APIs, live trades or deployed infrastructure. Paper state is not durable. Generic fee/slippage assumptions are not exchange or broker charges. Local research only; not investment advice.

## Remaining implementation

MySQL/Redis and durable execution, broker adapters and sandbox, React dashboard, strategy builder and scanner, secure API and pairing, FastAPI/Ollama/ML integration, deployment, compliance verification and end-to-end security review. See [status](docs/STATUS.md).
