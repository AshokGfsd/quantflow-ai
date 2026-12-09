# Automation control and reporting

The control page reports actual application readiness from the paper store, current published strategies, broker-token status, observed feed freshness and AI gateway reachability. It is not a certification of exchange or legal readiness.

The owner may enable a daily **paper activity** report at a configurable Asia/Kolkata time. The API process checks every 30 seconds; the database stores one report per local day and the scheduled run is deduplicated. Manual generation refreshes today's snapshot. The scheduler does not place any orders, generate signals, or assume that a calendar day is an exchange session. Missed prior-day jobs are not replayed. Reports count simulated fills and buy/sell notional and record virtual cash at generation, not marked profit or loss.

Notifications include paper fills, paper pause/resume, emergency stop and report creation. They can be acknowledged in the dashboard. Fill notifications are best effort; the transactional paper ledger is authoritative. Emergency stop disables reports, stops the observed quote feed and halts the existing virtual account; it does not cancel real or sandbox orders. No Telegram integration or automatic real/paper strategy execution is included.

Live execution remains disabled regardless of the readiness indicators. No live-order API route is exposed.
