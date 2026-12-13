# Orders

**Trading → Orders** lists every order the installation knows about, newest first, in one table:

| Source | From |
| --- | --- |
| Paper fill | Simulated fills (latest 200), marked manual, automatic or pending order |
| Paper pending | Pending paper orders (stop, limit and so on) with their state and filled quantity |
| Paper decision | Automated paper BUY or EXIT decisions, including blocked ones with the risk limit that blocked them |
| Broker sandbox | Upstox sandbox commands, when the sandbox is configured |
| Broker order / Broker trade | Today's Upstox or Zerodha order book and trades, **read-only**, after **Load broker orders** |

You can filter by source, or by text across instrument, ID, status and detail.

## Broker orders and trades

`GET /api/brokers/:provider/data/orders` and `/data/trades` read the broker's documented read-only endpoints:
- **Upstox:** `/v2/order/retrieve-all` and `/v2/order/trades/get-trades-for-day`
- **Zerodha:** `/orders` and `/trades`

They're reduced to display fields (ID, time in IST, symbol, side, quantity, price in paise, status, product, order type, tag). Nothing else from the broker response is kept, and the broker connection's one-call-a-second limit applies.

Nothing on this page places, changes or cancels an order. Paper orders are placed on **Paper orders**, sandbox commands on **Sandbox**, and real orders are not supported (see [LIVE_TRADING.md](LIVE_TRADING.md)).
