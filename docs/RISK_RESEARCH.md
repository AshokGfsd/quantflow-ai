# Paper risk and historical research scanner

The optional paper entry limits are persisted and checked under the same account lock as fills. Day boundaries use Asia/Kolkata. The gross-cost limit is the exact remaining FIFO cost of open paper positions, reconciled against stored cash and holdings, NOT marked market value. Existing limits now use this more precise interpretation. Optional daily realized loss limit blocks new buys after the realized loss reaches the threshold; exits remain possible unless account halt or other existing restrictions apply. Daily order count includes fills and blocks further buys, not exits. The daily buy limit counts gross simulated buy value. Existing paper pause blocks all fills. No real-money execution is available. Optional maximum FIFO cost per instrument controls absolute concentration; optional maximum gross open unrealized loss uses all losing positions before and after a proposed buy, without offset by profitable positions. It requires fresh observed marks for every current holding and the proposed instrument, failing closed if any are missing. It is not a start-of-day marked loss calculation. Sells remain subject to existing account halt, freshness, ownership and order limits but not these entry-only guards. Daily marked loss, sector/percent concentration, advanced automatic protective exits and full exchange calendar remain unimplemented.

The historical scanner evaluates a published paper strategy on a bounded list of user-supplied historical series and stores non-executable decision reports. The final candle is historical, not a verified live quote. No market feed subscription or autonomous order scheduler is connected. A strategy BUY/EXIT result is a research signal, not a recommendation or guaranteed outcome.

New fills have a durable execution sequence. Legacy fills without sequence are replayed by timestamp, and ambiguous same-time legacy records fail closed for reconciliation and risk-limited new entries. The reconciliation limit is 20,000 fills per account; larger ledgers require a future checkpoint/archive design. Reported realized P&L includes recorded configured simulation fees; price slippage is embedded in automated simulated fill prices. Actual taxes and exchange-specific charges are not calculated. No real trading account is involved.

## Daily marked loss limit

`maxDailyMarkedLoss` (paise, optional) blocks new simulated buys once today's marked P&L reaches minus the limit. Sells are never blocked.

- **Today's marked P&L** = current paper equity minus start-of-day equity, in Asia/Kolkata days.
- **Start-of-day equity** = cash before the first fill dated today, plus positions held at that moment valued at the exchange's previous close from the authorized Upstox feed.
- **Current equity** = cash plus open positions at fresh last-traded prices. Recorded simulated fees are included; exit costs are not.
- **Fails closed:** if any position held today lacks a fresh price or a previous close, buys are refused with the instruments named. Subscribe them in Market Watch.
- The realized-only limit (`maxDailyRealizedLoss`) still applies on its own.
- `GET /api/paper/valuation` returns the figure as `day`, and Portfolio shows it as **Today's marked P&L**.

## Entry controls

Optional limits that block new simulated buys. Sells, including protective exits, are never blocked. Each one that fires raises a `RISK_LIMIT_HIT` notification once per limit per day.

| Control | Field | Blocks a buy when |
| --- | --- | --- |
| Risk per trade | `maxRiskPerTrade` (paise) | Order value × the instrument's automated stop-loss (basis points), plus the fee, is over the limit. Without a stop-loss (manual or pending orders), the whole order value plus fee counts as at risk. |
| Order rate | `maxOrdersPerMinute` (1–600) | The account already has that many fills, buys or sells, in the last 60 seconds. |
| Price band | `maxPriceDeviationBps` (1–5000) | The fill price is further than the band from a fresh (15-second) observed quote for the instrument. With no fresh quote, buys are refused. It catches fat-finger manual prices and fills far from the market. |
| Circuit breaker | `maxConsecutiveLosses` (1–100) | That many trades closed today (IST) in a row at a loss. A winning close resets the count, and it starts again at zero each day. |

Margin checks for paper trading are the existing cash check (`Insufficient virtual funds`). Live margin checks need the live broker adapter.
