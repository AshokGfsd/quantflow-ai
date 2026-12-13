# Reproducible historical reports

Every browser run stores the validated strategy configuration, exact initial capital and complete candle array with canonical SHA-256 input hashes. Optional saved revision references must match the config exactly. The store limits saved runs to 100; export and explicitly remove old runs as needed. Reports include next-open trade fills, equity/drawdown, closed trades, cost estimates, exposure, win/loss and raw price benchmark. Daily-return-based Sharpe/Sortino are shown only with enough observations; they are indicative, not calibrated for gaps or irregular calendars. See assumptions on each report.

The chart displays supplied historical data and simulated equity only. Authorized broker import can prefill the dataset, but the browser submits user-controlled JSON and the report does not certify provider provenance. No real-market performance claim or automatic approval. Corporate actions, real brokerage/taxes, stop/limit/partial execution, portfolio backtests and full calendar integration remain outstanding.

## Execution assumptions

`POST /api/research/backtest` accepts an optional `assumptions` object. The Backtesting page has the same fields under **Execution assumptions**. Every setting is echoed in the result's `execution` block and spelled out in `assumptions`; saved runs store them in the run configuration (engine `single-instrument-v3`).

| Setting | Default | Behaviour |
| --- | --- | --- |
| `spread` | `{"mode":"NONE"}` | `{"mode":"FIXED","bps":10}` pays half the spread on each fill, on top of slippage. `{"mode":"HIGH_LOW_ESTIMATE"}` estimates it with the Corwin–Schultz high-low estimator from the two candles **before** the fill, so a fill never uses its own range. |
| `participation` | none | Share (0.001–1) of the previous candle's volume an order may fill per candle. Without it, an order fills whole or is rejected when larger than that volume. |
| `maxFillCandles` | 1 | With participation, how many candles an order keeps filling before the rest expires. The fills are marked `PARTIAL`, and the expiry is listed under rejections. |
| `latencyCandles` | 0 | Extra candles between the signal and the fill: 0 fills at the next candle's open. |
| `protection` | none | `stopLossBps` and/or `targetProfitBps` from the average entry price, checked inside every candle with the conservative rules below. |

**Intrabar order is unknown, so the assumptions are conservative:**

- When a candle touches both the stop and the target, the stop is assumed to have come first.
- On the entry candle only the stop counts (a target there would need the price to rise after the open fill).
- A stop fills at the lower of the candle's open and the stop level, so a gap down fills at the open.
- A target fills at the target level, not at a better open.
- Protective fills pay slippage and spread like any other sell.

An exit signal cancels the unfilled part of an entry order. The round trip, win/loss and per-regime statistics run from the first entry fill until the position is flat again.

## Benchmark comparison

Pass `benchmark` (candles in the same format, for example NIFTY 50 over the same period) to get `benchmark.return`: buy and hold from the first benchmark candle at or after the test start to the last one at or before its end. The result also gives `strategyReturn` and `excessReturn`. The instrument's own buy-and-hold return is always in `metrics.rawBenchmarkPriceReturn`. A benchmark that does not cover the test period is rejected. Comparisons describe the past only.

Corporate actions are still not adjusted for. Use split- and bonus-adjusted candles from your data provider.
