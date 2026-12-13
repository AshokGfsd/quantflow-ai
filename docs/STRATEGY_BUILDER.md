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

## Opening range and time of day

- `openingRangeHigh` / `openingRangeLow` with `minutes` (5–120): the high or low of the regular NSE session's first minutes from 09:15 IST, built from candles that start inside the range. The value appears only on candles that start after the range has closed, so a candle never sees its own future, and it resets each day. Use intraday candles whose interval divides the range (1, 3, 5 or 15 minutes for a 15-minute range); on daily candles it stays empty and the rule never matches.
- `minuteOfDay`: the candle's start time as minutes since midnight IST (09:15 is 555, 15:15 is 915), for time-based exits.

The **Opening range breakout** template buys when the close crosses above the 15-minute opening-range high and exits when it crosses below the opening-range low or at 15:15 IST.

## Entry filters

A strategy may carry optional `filters`. They are checked only when the entry rule matches, and they can only stop that entry: they never open a position, and exits are never filtered.

| Filter | Shape | Passes when |
| --- | --- | --- |
| Regime | `{"regime": {"trends": ["TREND_UP", "RANGE"], "volatilities": ["NORMAL"]}}` (either list or both) | The candle's ADX trend regime and ATR volatility band are in the lists. Before enough history (warm-up) it does not pass. |
| Liquidity | `{"liquidity": {"period": 20, "minAverageVolume": 10000}}` | The average volume over the period is at least the minimum. |
| Model | `{"model": {"minProbability": 0.55}}` (0.50–0.99) | The approved model installed on Core scored the candle at or above the minimum. |

The model filter fails closed. Without a score (no approved model, a model for another instrument or interval, a scoring error) the entry is skipped and the decision record says why. The model can therefore veto an entry but never create one. Backtests on supplied candles have no model scores: the result's `filters.model` says `NOT_EVALUATED`, and every entry the filter gates is blocked. `filters.blockedEntries` counts the entries any filter stopped, with up to 20 examples. The scanner applies the filters too, so a model-filtered strategy does not signal there.

The **ML probability filter** template is the 9/21 EMA crossover with a 0.55 model filter.
