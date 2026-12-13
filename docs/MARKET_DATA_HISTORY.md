# Historical candles

`POST /api/brokers/:provider/history` with `{instrument, interval, from, to}` returns candles for any range. Core splits the range into the largest spans one broker request allows, fetches them one after another (the broker connection allows one call a second, so Core waits 1.1 s between requests and retries if the broker is busy), and merges the candles with duplicates removed.

| Interval | Upstox per request | Kite per request | History starts |
| --- | --- | --- | --- |
| `1m` | 1 month | 60 days | Jan 2022 (Upstox) |
| `3m`, `5m` | 1 month | 100 days | Jan 2022 |
| `15m` | 1 month | 200 days | Jan 2022 |
| `30m` | 1 quarter | 200 days | Jan 2022 |
| `1h` | 1 quarter | 400 days | Jan 2022 |
| `1d` | about 10 years | 2,000 days | Jan 2000 |
| `1w` | about 10 years per request | not offered | Jan 2000 |

**Limits:**
- **Requests:** at most 40 per call, for example about three years of 1-minute candles, or the full daily history in three requests.
- **Candles:** at most 100,000 per call.
- **Dates:** the end date cannot be in the future. A start date before the interval's history begins is moved forward, and the response says so (`clampedFrom`).

**Where it's used:** the Trading Terminal, the Connections history import and the hand-off to Backtesting. The research archive still stores only `1m`, `5m` and `1d`.

Upstox's published limits: [Historical candle data V3](https://upstox.com/developer/api-documentation/v3/get-historical-candle-data).

## Instruments table

Every NSE equity returned by an authorized Upstox instrument search is stored in `instruments` (migration 042): instrument key, symbol, name, source, and when it was first and last seen. It is a cache of search results, not a complete instrument master.

When the broker search is unavailable (no login, no analytics token, broker error), Market Watch searches this local copy instead. The result is marked `LOCAL_INSTRUMENT_CACHE` and comes with a note. `GET /api/instruments/names?keys=…` resolves symbols and names for known keys.
