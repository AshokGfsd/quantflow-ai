# RangeMap method

A port of the owner's TradingView indicator "Buy/sell with RangeMap" into the strategy engine, so the method can be backtested, run on paper and used as a model input. It is **not** a trading edge until a backtest on real data says so. Nothing here changes the language model's weights.

## The method

1. **Opening range.** The high and low of the first minutes of the NSE session (09:15 IST, 5 to 120 minutes, 15 by default). It exists from the first candle after the range closes.
2. **Six levels.** Resistance (the range high), Support (the low), two extensions above (low + 1.618 and 2.618 times the range) and two below (high minus the same).
3. **Bands.** Each level is a band, not a line. Its half thickness is 25% of the 14-period ATR (so the band is half an ATR thick), capped at 20 points, at least 2 ticks, and never more than 25% of the gap to the nearest other level.
4. **Breakout.** A candle closes beyond a band's edge plus 0.05 ATR, having closed inside or below before. The level then waits.
5. **Retest.** Within 15 candles price must come back to within 0.15 ATR of the band edge. A close through the far edge by 0.1 ATR cancels the wait.
6. **Confirmation.** On or after the retest a candle must close back beyond the edge, be bullish (long) or bearish (short), have a body of at least 20% of its range, and close within 1 ATR of the edge.
7. **Spacing.** At least 3 candles between signals at the same level. If some levels signal long and others short on the same candle, the candle is neutral.

## In QuantFlow

- Operands `rangemapLong` and `rangemapShort`, each with `minutes` (5 to 120). The value is 1 on the confirming candle, else 0, and empty before the range has closed. They use only past candles.
- The template **RangeMap breakout retest** buys on `rangemapLong`, exits on `rangemapShort` or at 15:15 IST, with one trade a day inside 09:30 to 14:30.
- The strategy engine is long only, so short signals are used as exits.
- Code: `packages/strategy-engine/rangemap.mjs`. Tests: `rangemap.test.mjs` (12 tests, including a causality check).

## What differs from the Pine script

Ported with its default settings: current-session opening range, "Close beyond edge" confirmation, manual-clamp band sizing, all six levels tracked, no volume filter.

Not ported:
- supply and demand zones, and the "STRONG" measured-move confluence colouring;
- the previous-day high and low range source;
- the "High / low break" confirmation mode and the volume filter;
- drawings, labels and alerts.

Known small differences:
- The NSE tick is fixed at 5 paise and the thickness cap at 20 points (2,000 paise).
- The opening range always uses IST and the NSE session, not an exchange timezone setting.
- The ATR is computed on the candles the strategy runs on, as the indicator does on its chart.

## Checked and not checked

- The logic was written from the script's code and covered by unit tests on hand-built candles: levels, bands, breakout, retest, cancellation, expiry, short side, weak bodies, new sessions and causality.
- It was **not** compared against TradingView output on the same chart, so small differences in edge cases are possible.
- It was **not** backtested on real market data. Run it from Backtesting on your archived candles, and judge it after costs.
