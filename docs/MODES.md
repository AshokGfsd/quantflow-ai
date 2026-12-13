# Operating modes

The header shows the installation's current mode, worked out from live state by `GET /api/mode` and refreshed every 15 seconds. Hover over it to see the reasons when it is degraded.

| Mode | Shown as | When |
| --- | --- | --- |
| `DEGRADED` | Degraded | The database is unavailable, or paper automation is armed and Upstox authorization is missing or expired, or the market feed is not connected during the regular session |
| `EMERGENCY_STOP` | Paused | Paper execution is paused (emergency stop or Pause paper execution) |
| `PAPER_RUNNING` | Paper automation on | Paper automation is armed and has what it needs |
| `BACKTESTING` | Backtesting | A historical or portfolio backtest is running |
| `PAPER_IDLE` | Paper mode | None of the above |
| `LIVE_PENDING_AUTHORIZATION`, `LIVE_ARMED`, `LIVE_RUNNING` | none | **Reserved.** Live order placement is not built, so these modes are never returned (see [LIVE_TRADING.md](LIVE_TRADING.md)) |

When several conditions hold, the first row that applies wins. The regular session is 09:15–15:30 IST on NSE trading days from the exchange calendar.
