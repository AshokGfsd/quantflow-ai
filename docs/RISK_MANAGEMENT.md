# Risk management

All limits below apply to the **paper** account. Live trading is locked (`LIVE_TRADING.md`), so these limits protect a simulation. They are written so the same checks can sit in front of real orders later, but nothing here has been tested against real money.

## Limits, by where they are stored

| Limit | Where | Table (migration) |
| --- | --- | --- |
| Maximum order value, maximum position quantity, maximum quote age | Paper account | `paper_accounts` (001) |
| Daily order count, open positions, gross cost, daily buy value | Risk limits | `paper_risk_limits` (005) |
| Cost per instrument, open loss | Portfolio limits | `paper_portfolio_limits` (017) |
| Daily realized loss | Daily loss guard | `paper_daily_loss_limits` (010) |
| Daily marked-to-market loss | Marked loss guard | `paper_daily_marked_loss_limits` (023) |
| Risk per trade | Entry controls | `paper_entry_controls` (024) |
| Stop new entries | Entry stop | `paper_entry_stops` (025) |
| Protective exits per automated position | Strategy protection | `paper_auto_protection` (020) |

## How a check runs

1. An order, manual or automatic, goes to the paper store in one database transaction.
2. The paper engine checks the order value, position size, funds and quote age. A quote older than the account's limit, or a market that is not in its normal session, is refused.
3. The account and entry limits above are read in the same transaction. A breach rejects the order and records which limit it was.
4. Only if every check passes does the fill, with its charges, commit.

Automatic decisions record the risk result as `PASSED`, `BLOCKED` (with the limit named) or `UNCONFIRMED`. See `PAPER_AUTOMATION.md`.

## Emergency controls

Stop new entries, pause strategies, cancel pending orders, and close selected or all positions. Each action is confirmed by a typed phrase, does only what it names and reports what failed. See `EMERGENCY_CONTROLS.md`.

## What is not covered

- No limit is enforced by the AI server. The AI side cannot place orders at all (`SECURITY_REVIEW.md`).
- Short selling is not simulated, so there is no margin or short-exposure limit.
- No limit was checked against a real broker's rules, margins or exchange price bands.
- The checks run in Core, so a bug there is not caught by a second system.
