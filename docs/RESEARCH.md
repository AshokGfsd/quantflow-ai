# Research and simulation modules

Run Node.js >=22.16.0:
```
npm test
node scripts/backtest.mjs strategy.json candles.json 10000000
```

The CLI takes authorized historical OHLCV JSON rows with timestamp (ascending epoch milliseconds), open, high, low, close (integer paise), and volume (whole shares). The starting capital is integer paise. Use only private permitted historical data.

Strategy schema example (educational, not a profitable strategy):
```json
{
  "entry": {"left":{"kind":"ema","period":5},"op":"crossAbove","right":{"kind":"ema","period":20}},
  "exit": {"left":{"kind":"ema","period":5},"op":"crossBelow","right":{"kind":"ema","period":20}},
  "quantity":1,
  "maxOrderValue":100000,
  "feeBps":10,
  "slippageBps":5
}
```

Supported operands: close, volume, constant, sma, ema, rsi. Operators: gt, lt, gte, lte, crossAbove, crossBelow. Nested all/any groups are bounded and no arbitrary code is executed. Indicator values are calculated sequentially. Orders use next-bar opening price and conservative rounding, with prior-bar volume as a rough liquidity proxy. Fee/slippage rates are generic configurable assumptions, not actual broker fee schedules. No portfolio simulation, stop orders, partial fills, corporate actions, or tax calculations yet. Only single-instrument long-only research; no live orders.

## Market regimes

Every backtest labels its candles with a market regime and reports how the strategy did in each.

- **Trend** comes from Wilder's ADX(14). ADX of 25 or more is trending, with the direction from +DI against −DI: `TREND_UP` or `TREND_DOWN`. Below 20 is `RANGE`, and in between is `UNSETTLED`.
- **Volatility** comes from ATR(14) divided by close, ranked against the last 100 candles. The top 20% is `HIGH`, the bottom 20% is `LOW`, and the rest is `NORMAL`.
- **Warm-up:** ADX needs 27 candles before it gives a label, and volatility needs about 113.
- **No look-ahead:** each label uses only that candle and earlier ones. Tests check that changing later candles never changes earlier labels.

The report's `regimes` section has the latest candle's regime, the share of candles in each regime, and closed trades grouped by the regime at their entry signal (count, win rate, net P&L). The per-regime P&L adds up to realized P&L. The Backtesting page shows this as **Market regimes**.

Strategies can also use `adx`, `plusDi` and `minusDi` (with a `period`) as operands, for example "enter only when ADX is above 25". The **ADX trend filter** template does this, and AI strategy generation knows these operands.

Regimes describe the past; they are not a forecast. A handful of trades in one regime is not evidence that a strategy suits it.
