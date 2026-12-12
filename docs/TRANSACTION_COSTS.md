# Transaction costs in backtests

Single-instrument and portfolio backtests can charge each simulated fill with Indian statutory charges for NSE cash-market equity, plus your broker's brokerage plan. Pass `costModel` with the request, or choose **NSE statutory charges + brokerage** on the Backtesting and Portfolio Research screens. Without `costModel`, a backtest keeps the strategy's flat `feeBps`, as before.

```json
{"kind": "NSE_EQ_STATUTORY", "product": "DELIVERY", "brokerage": {"bps": 0, "minPaise": 2000, "maxPaise": 2000}, "dpSellPaise": 2000}
```

## Rates (schedule `NSE_EQ_2026_03`, verified from 1 March 2026)

| Charge | Delivery (CNC) | Intraday (MIS) | Source |
| --- | --- | --- | --- |
| STT | 0.1% on buy and sell | 0.025% on sell | Finance Act 2026, NSE/FATAX/73524 (unchanged for equity from 1 April 2026) |
| Exchange transaction charges with IPFT | Rs 307 per crore, each side | Same | NSE/FA/73061 (Rs 306.99 + Rs 0.01 IPFT, from 1 March 2026) |
| SEBI turnover fee | Rs 10 per crore, each side | Same | SEBI (Payment of Fees) Regulations |
| Stamp duty | 0.015% on buy | 0.003% on buy | Indian Stamp Act 1899, Schedule I Art. 56A (from 1 July 2020) |
| DP charge | `dpSellPaise` per delivery sell | None | Your broker's plan |
| Brokerage | `brokerage` plan per order | Same | Your broker's plan |
| GST | 18% on brokerage, transaction, SEBI and DP charges | Same | Broker practice, as in Upstox help article 257195 |

## How the plan fields work

- Brokerage per order = value × `bps` / 10,000, limited to between `minPaise` and `maxPaise`.
- A flat Rs 20 per order is `{"bps": 0, "minPaise": 2000, "maxPaise": 2000}`.
- "Rs 20 or 0.05%, whichever is lower" is `{"bps": 5, "minPaise": 0, "maxPaise": 2000}`.
- Zero brokerage is all zeros.
- Every component is rounded up to the paise per fill, so the simulation never undercharges. Brokers round some items per contract note (STT to the rupee), so a real note can differ by a few paise.

## What a report shows

- Each trade carries its own `charges` breakdown, and `fee` is its total.
- The run carries `charges` totals by component and the `costModel` it used. Saved runs store the cost model with the configuration, so they reproduce exactly.
- Candles dated before 1 March 2026 use the same rates, and the report's assumptions say so. Earlier exchange charges and STT rates were different.

## Paper trading

Set the same cost model for the paper account on **Risk & Research → Paper trading charges**, or `POST /api/paper/cost-model` with `{"costModel": {...}}` (`null` returns to flat `feeBps`). It is stored in `paper_cost_models` (migration 026).

- With a model set, every new paper fill (manual, automated and pending) is charged from the schedule instead of `feeBps`. The breakdown is stored per fill in `paper_fill_charges` and returned as `charges` in receipts and history.
- A fill whose charges would exceed its own value, such as one ₹1 share against a ₹20 brokerage, is refused.
- Earlier fills keep the fee they were recorded with, so the ledger still reconciles.
- DP charges apply to each delivery sell. Brokers usually charge them once per scrip per day, so the simulation can overstate them when you sell the same stock several times a day.
- Automated decision reports still estimate the fee from the strategy's `feeBps`. The ledger records the actual scheduled charge.

## Not covered yet

- Derivatives charges, clearing charges, and broker charges other than brokerage and DP.
