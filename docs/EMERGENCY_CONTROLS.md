# Emergency controls

The Automation screen's **Emergency controls** panel, and `POST /api/paper/emergency`, offer separate paper actions. Each one does only what it names and returns `completed` and `failed` lists, so anything not done is shown, never hidden. None of them reaches a live broker.

| Action | Confirmation | What it does | What it does not do |
| --- | --- | --- | --- |
| `STOP_ENTRIES` | `STOP_NEW_PAPER_ENTRIES` | Blocks new paper buys, durably (migration 025), until resumed | Sell, cancel or disarm anything |
| `RESUME_ENTRIES` | `RESUME_NEW_PAPER_ENTRIES` | Allows new buys again | Re-arm strategies |
| `PAUSE_STRATEGIES` | `PAUSE_PAPER_AUTOMATION` | Disarms the paper runner and automatic pending matching | Touch positions or pending orders |
| `CANCEL_PENDING` | `CANCEL_ALL_PENDING_PAPER_ORDERS` | Disarms pending matching and cancels every open pending order | Sell positions |
| `CLOSE_SELECTED` | `CLOSE_SELECTED_PAPER_POSITIONS`, plus `instruments` | Disarms automation, then sells each selected whole position at its fresh observed price | Sell a position with no quote fresher than 15 seconds |
| `EXIT_ALL` | `EXIT_ALL_PAPER_POSITIONS` | The same, for every open position | Same as above |

## Notes

- **Exits** record a simulated sell at the last observed trade price, with no fee and no slippage. A position whose quote is missing or stale is listed under `failed` with the reason. Subscribe it in Market Watch, or close it with a manual order.
- **Paused account:** if paper execution is paused (the existing pause, also called the emergency stop), exits are refused and reported, because a paused ledger accepts no fills. Resume it first.
- **Notifications:** each action records an event (`ENTRIES_STOPPED`, `ENTRIES_RESUMED`, `STRATEGIES_PAUSED`, `PENDING_CANCELLED`, `POSITIONS_CLOSED`) and sends its fixed Telegram notice.
- **Not retried:** an exit that fails because the ledger did not confirm it is not retried automatically. Check the paper ledger first.
