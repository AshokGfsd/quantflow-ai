# Upstox V3 live quote monitoring

The adapter uses the official V3 authorized WebSocket URI endpoint and the LTPC subset of the published V3 Protobuf schema. See https://upstox.com/developer/api-documentation/v3/get-market-data-feed/ and https://upstox.com/developer/api-documentation/get-market-data-feed-authorize-v3/ and the official Upstox Python SDK schema https://github.com/upstox/upstox-python/blob/master/examples/websocket/market_data/v3/MarketDataFeedV3.proto.

Authorize Upstox through Connections, then enter up to 100 NSE equity instrument keys in Market Watch. Only one connection is opened by this process. Each reconnect requests a fresh single-use URL, checks the Upstox host/path and requires WSS certificate verification; no redirects are followed. The signed URL is never returned to the browser or logged. Reconnects are bounded, stale data is labeled, and prices are cleared on disconnect. Broker authorization changes stop the feed.

This is private read-only quote monitoring, not a trade-by-trade feed. Last traded quantity is not summed as volume, snapshots are not fabricated into candles, and neither the scanner nor the paper ledger automatically executes from these quotes. Market status is informational and cannot authorize execution. Only cash equity instrument keys, LTPC, one process, and volatile subscriptions are supported. Full market depth, cumulative volume reconciliation, durable watchlists, instrument search, Zerodha live feeds and live credential verification remain pending. The tests use encoded fixtures and fake sockets; actual broker connectivity requires the owner's authorized account.

## Indices and F&O contracts

Besides NSE equities (`NSE_EQ|ISIN`), the live feed accepts:
- the main NSE indices: `NSE_INDEX|Nifty 50`, `Nifty Bank`, `Nifty Fin Service`, `Nifty Midcap 50`, `Nifty IT` and `India VIX`;
- NSE F&O contracts by their Upstox token (`NSE_FO|<digits>`).

Market Watch has one-click buttons for NIFTY 50, NIFTY BANK and INDIA VIX. Each row of the option chain has a **Watch** button for its call and put. Both use `POST /api/market/watch`, which adds the keys to the running feed and keeps what is already watched (up to 100 keys).

Indices have no trades. When an index update carries no time, the feed uses the update's own timestamp, so freshness still works. A contract update without a trade time is ignored, as for equities. Quotes carry `kind`: `EQUITY`, `INDEX` or `FUTURES_OPTIONS`.

Indices and F&O contracts are only watched. Paper trading, pending orders, watchlists and strategies still accept NSE equities only.
