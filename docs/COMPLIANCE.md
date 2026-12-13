# Compliance

QuantFlow AI trades on paper only; it cannot send a real-money order (see [LIVE_TRADING.md](LIVE_TRADING.md)). This page records the rules that apply to API order flow in India and how the installation handles them, so the groundwork is in place and checked before live trading is ever considered.

## Rules that apply

The SEBI framework for retail algorithmic trading became mandatory for every broker on 1 April 2026. For a retail client who writes their own algorithm and places orders through a broker API:

- **Static IP.** API orders must come from a static IP address registered with the broker: one primary, optionally one backup. A home connection with a changing IP does not qualify.
- **Order rate.** At or below 10 orders per second per exchange segment, the strategy does not need exchange registration; the broker tags the orders with a generic algo ID. Above it, the algorithm must be registered. Placing, modifying and cancelling all count.
- **No market orders** for algo orders.
- **Daily login** with two-factor authentication at the start of each trading day.

Brokers can set stricter limits. Check your broker's current terms and the exchange circulars before going live; this summary is not legal advice. Sources: [NSE retail algo FAQ](https://nsearchives.nseindia.com/web/sites/default/files/inline-files/FAQ_Retail_Algo_03112025_NSE.pdf), NSE circulars NSE/INVG/67858 and NSE/MSD/67753.

## Compliance settings

**Trading → Live Trading → Compliance settings** holds:

| Setting | Rule enforced by validation |
| --- | --- |
| Registered static IP, optional backup | Valid IPv4 or IPv6; the backup needs a primary and must differ |
| Public IP check service | HTTPS, no credentials in the URL; default `https://api.ipify.org?format=json` |
| Maximum order actions per second | 1–10, the exchange threshold; default 5 |
| Order tag | Optional, 1–20 of `A–Z a–z 0–9 _ -` |
| Order types | Fixed: limit only |
| Segments | Fixed: NSE equity |
| Notes | Up to 500 characters |

**Storage.** The settings are kept in the Core database (migration 029), so Core backups include them. **Download compliance.json** exports them as a file, and **Load compliance.json** loads a file into the form for review before saving. Saves are optimistic: a save from an outdated page is refused.

**Review.** Every change clears the owner's review and records a `COMPLIANCE_CHANGED` event, so a change is never silently accepted. **Record review** marks the current revision as checked against the broker's registration.

## Static IP check

Core asks the configured HTTPS service for its public address and compares it with the registered IPs:
- **On demand:** with **Check public IP now**.
- **Scheduled:** 15 seconds after start and every 6 hours after that, when a static IP is registered.

The result is kept in memory. A check older than 24 hours no longer counts.

## The gate

`GET /api/compliance` returns `gate`, the list of reasons API order flow would not be allowed:
- the settings were not reviewed
- no static IP is registered
- the IP has not been checked, or the check failed
- the IP doesn't match
- the check is more than 24 hours old

The Live Trading checklist shows the static IP and review items from it.

## Where the settings are applied today

**Broker sandbox commands** (Upstox sandbox, no real money):
- Each place, modify or cancel takes a slot from a rolling one-second order-rate limiter capped at the configured maximum. The sandbox's own limit of one request a second still applies on top.
- Each PLACE carries the order tag when one is set; Upstox's place-order API accepts an optional `tag`.
- Sandbox orders are limit orders only.

Any future live adapter must call the same gate, rate limiter and tag before every order action.

## API

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/compliance` | none |
| POST | `/api/compliance` | `{settings, revision}` |
| POST | `/api/compliance/review` | `{revision, confirmation: "REVIEWED_COMPLIANCE_SETTINGS", note}` |
| POST | `/api/compliance/static-ip-check` | `{}` |
| GET | `/api/compliance/export` | none |
