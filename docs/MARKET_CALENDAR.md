# NSE trading calendar

QuantFlow checks the NSE equity (capital market segment) calendar before any automated paper activity. A date counts as a regular trading day only when its year is covered by a verified source and no source marks it as a holiday or special session.

## Sources

| Source | Covers | Where |
| --- | --- | --- |
| NSE circulars, kept in code | 2026 | `packages/market-data/calendar.mjs` (`NSE_EQ_BASELINE`), citing NSE/FAOP/71777 (12 Dec 2025) and NSE/CMTR/72260 (12 Jan 2026, the 15 January election holiday) |
| Upstox holiday API | The current year, once synced | `GET /v2/market/holidays`, stored in `exchange_calendar_days` and `exchange_calendar_syncs` (migration 022) |

A holiday from either source closes the day. A broker sync cannot reopen a holiday from a circular. Where the two disagree, the Market Watch calendar panel lists the dates.

## Day statuses

| Status | Meaning | Paper automation and pending matching |
| --- | --- | --- |
| `TRADING` | Verified regular session | Allowed (other checks still apply) |
| `WEEKEND` | Saturday or Sunday | Blocked |
| `HOLIDAY` | NSE trading holiday | Blocked |
| `SPECIAL_SESSION` | Exchange trades only a special session, such as Muhurat trading | Blocked |
| `UNVERIFIED` | No verified calendar for that year | Blocked until a source covers it |

The daily archive synchronization skips weekends, holidays and special sessions. On an unverified weekday it still runs, because it only reads history.

## Keeping it current

- With Upstox authorized, Core syncs the current year's holidays at most once every 20 hours, and retries hourly after a failure. **Sync holidays from Upstox** on Market Watch runs it on demand.
- NSE announces each year's holidays by circular, usually in December. When the next year's circular is out, add it to `NSE_EQ_BASELINE` with its reference. Until then, that year's weekdays stay `UNVERIFIED` unless the Upstox sync covers them.
- NSE can add a holiday at short notice, as it did for 15 January 2026. The Upstox sync picks those up. Otherwise, add the date to the baseline with the circular reference.

## API

- `GET /api/market/calendar`: today, next trading day, upcoming closures (120 days), coverage with sources, discrepancies, last sync error.
- `POST /api/market/calendar/sync` with `{}`: fetch the current year from Upstox now.
