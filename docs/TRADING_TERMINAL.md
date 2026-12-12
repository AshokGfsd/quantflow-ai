# Trading Terminal

**Trading → Trading Terminal** charts any Upstox NSE equity key (for example `NSE_EQ|INE002A01018`) from authorized broker history. It is read-only: nothing on the page places an order, paper or real.

## Loading a chart

- **Data:** the chart uses the same Upstox history request as Connections: 1-minute, 5-minute or daily candles, up to 30 days per load. The default range is 2 days for 1-minute candles, 7 days for 5-minute and 30 days for daily.
- **Instrument suggestions:** taken from your watchlists and the instruments in the Market Watch feed.
- **Times:** all times are IST.

## Reading the chart

- **Candles and volume:** each candle is drawn with a volume bar below it.
- **Price readout:** shows date and time, open, high, low, close, volume, and the change from the previous close. It covers the candle under the pointer, or the latest one.
- **Overlays:** SMA 20, EMA 50, VWAP (intraday only), Bollinger 20/2 and Supertrend 10/3. They use the same indicator code as strategies and backtests, so a line on the chart matches what a strategy condition sees.
- **Regime:** the latest candle's market regime (see [RESEARCH.md](RESEARCH.md#market-regimes)).
- **Live price:** a dashed line, shown when Market Watch is subscribed to the same instrument; it refreshes every 3 seconds. Candles don't update by themselves; load again to refresh them.

## Controls

| Action | Mouse or touch | Keyboard (focus the chart) |
| --- | --- | --- |
| Inspect a candle | Move the pointer over it | ← and → |
| First or latest visible candle | | Home and End |
| Zoom (20 candles to all) | Zoom in, Zoom out | + and − |
| Move through time | Earlier, Later | Shift + ← and Shift + → |

**Backtest these candles** sends the loaded candles to Backtesting.
