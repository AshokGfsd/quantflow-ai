# Strategy builder

Strategies are long-only rule sets evaluated on completed candles: an **entry** and an **exit** condition, an order quantity, a maximum order value (paise), and fee and slippage assumptions (basis points). Rules compare two operands with `gt`, `lt`, `gte`, `lte`, `crossAbove` or `crossBelow`, and can be combined with `all` (AND) or `any` (OR). No code is executed: every config is validated against a fixed schema.

**Operands:** price and volume (`close`, `open`, `high`, `low`, `volume`, `vwap`), constants, and indicators: `sma`, `ema`, `rsi`, `atr`, `volumeSma`, `highestHigh`, `lowestLow`, `momentum`, Bollinger bands, `supertrend`, MACD line, signal and histogram, `adx`, `plusDi` and `minusDi`. The Trading Terminal draws the same indicator code, so a chart line matches what a rule sees.

**Templates** in the builder are educational starting points, not recommendations.

## Revisions

Each strategy has numbered revisions.
- **Save as new draft** adds a revision.
- **Publish for paper** marks the current draft as eligible for paper automation.
- **Archive** hides a strategy without deleting it.
- **Concurrent edits:** every change states the revision it was made from, so an edit based on an older revision is refused.

## Revision tools

| Tool | What it does |
| --- | --- |
| Export as JSON | Downloads the selected revision as a `quantflow-strategy` file with a SHA-256 checksum of its rules |
| Import strategy file | Creates a new strategy (version 1, draft) from such a file. A file whose rules were edited or damaged after export is refused (checksum mismatch), as is any config that fails validation |
| Duplicate | Creates a new strategy from the selected revision |
| Compare | Lists every setting that differs between two revisions, by path (for example `entry.right.period`) |
| Roll back | Saves the selected earlier revision's rules as a new draft. Nothing is deleted; publish it again to use it for paper trading |

Every action is recorded in the strategy audit log as `CREATED`, `REVISED`, `PUBLISHED_PAPER`, `ARCHIVED`, `RESTORED`, `ROLLED_BACK`, `DUPLICATED` or `IMPORTED` (migration 032).

## API

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/strategies/:id/export?version=N` | none |
| POST | `/api/strategies/import` | `{file}` |
| POST | `/api/strategies/:id/duplicate` | `{version, name}` |
| POST | `/api/strategies/:id/rollback` | `{expectedVersion, toVersion}` |
