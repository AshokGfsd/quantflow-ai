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
