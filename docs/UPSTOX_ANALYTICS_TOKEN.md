# Upstox analytics token

The Upstox analytics token is a read-only token, valid for a year, generated in Upstox Developer → My Apps → Analytics. It cannot place, modify or cancel orders, and Upstox allows one per account; generating a new one revokes the old one. Market data APIs accept it without a static IP.

## What Core uses it for

When there is **no current daily login**, Core uses the analytics token for market data only:

| Uses the analytics token | Still needs the daily login |
| --- | --- |
| Historical and intraday candles (backtests, Trading Terminal, scanner, archive sync, paper automation) | Profile, funds, holdings, positions |
| Market quotes and depth, option chain | Today's broker orders and trades |
| Instrument search, news, exchange holidays | Broker sandbox |
| The live market data feed | |

**Preference:** a current daily login is always preferred.

**Effects of a valid analytics token:**
- Paper automation can be armed without the daily login, and the header doesn't show "Degraded" for a missing login.
- The 08:30 "login required" alert is not sent.
- The exchange calendar keeps syncing.

## Adding it

**Connections → Upstox analytics token**: paste the token and the expiry date Upstox shows.
- **Check before saving:** Core tries the token on a market-data endpoint (`/v2/market/holidays`) before storing it.
- **Storage:** encrypted with the broker key (migration 031). Core treats it as expiring at 03:30 IST on the expiry date.

## Expiry and rejection

- **Expiry warning:** from 14 days before expiry, the health watcher sends `ANALYTICS_TOKEN_EXPIRING` once a day.
- **Rejection:** if Upstox rejects the token (401), Core stops using it and the card says to generate a new one.
- **Removal:** **Remove** deletes it.
