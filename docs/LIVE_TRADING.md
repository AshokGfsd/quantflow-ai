# Live trading

**Live trading is locked.** QuantFlow AI trades on paper only. The codebase has no live order placement, so no setting, button or API can send a real order.

**Trading → Live Trading** shows that lock and a readiness checklist, computed from the real installation by `GET /api/live/readiness`:

| Check | Done when |
| --- | --- |
| Authenticator code required | `QF_TOTP_SECRET` is set on Core |
| Upstox authorized | A current Upstox authorization exists |
| Paper account | The virtual account exists |
| Protective risk limits | A daily loss limit (realized or marked), risk per trade, the consecutive-loss circuit breaker and the order rate limit are all set |
| Paper days | At least 20 IST days with paper fills |
| Closed paper trades | At least 30 sell fills |
| Paper results | Realized paper P&L after charges is zero or more |
| Static IP | *Not available yet* (QF-046) |
| Compliance settings | *Not available yet* (QF-057) |
| Live order placement | **Always missing**: not built |

Passing every owner-side check unlocks nothing. Live order placement (QF-041 to QF-059) needs the owner's explicit decision, broker sandbox testing and a static IP registered with the broker, as the master plan requires. Until then those tasks stay blocked.
