# Scanner

**Trading → Scanner** ranks up to 25 NSE equities by a transparent, long-only attention score. It is read-only: it never places or suggests orders, paper or real.

## Data

For each instrument, the scanner reads Upstox 5-minute history for the last 7 days, plus today's 1-minute candles grouped into IST-aligned 5-minute candles. Only closed candles are used; the 5-minute candle still forming is ignored. The latest 400 candles are kept, and an instrument with fewer than 60 is skipped and listed with the reason.

## Score (0–100)

| Component | Points | Full marks when |
| --- | --- | --- |
| Trend | 30 | The [market regime](RESEARCH.md#market-regimes) is trend up with ADX 50 or more (15 at ADX 25). A range or unsettled market scores 5, a downtrend 0. |
| Momentum | 25 | The 20-candle return is 2 or more times the volatility expected over 20 candles (ATR/close × √20). |
| RSI(14) | 15 | RSI is between 50 and 70. 40–50 or 70–80 scores 8. |
| Relative volume | 15 | The last candle's volume is 2× or more the previous 20 candles' average. |
| Strategy signals | 15 | Any published paper strategy has an entry signal on the last closed candle. |

**Why** on each row shows every component's value and points. The score points out what to look at; it is not a prediction and is not used by paper automation.

## Running

- **Scan now** runs in the background; the page shows progress.
- **Scan automatically:** with this on, a scan runs every 5–60 minutes on weekdays between 09:20 and 15:30 IST.
- **Upstox calls:** the broker connection allows one call a second, and paper automation makes its call a few seconds into each minute. To leave room for it, the scanner only calls Upstox between seconds 25 and 55, and waits and retries if the broker is busy. A scan therefore takes about 2 seconds per instrument plus waiting time: a few minutes for 25 instruments.
- **Authorization:** if Upstox authorization has expired, the scan stops and says so.
- **Settings:** settings and results are kept in memory and reset when the Trading Core restarts.

**Chart** opens the instrument in the [Trading Terminal](TRADING_TERMINAL.md).

## API

- `GET /api/scanner`: settings, status, progress, ranked results and skipped instruments.
- `POST /api/scanner/config`: `{instruments, intervalMinutes, enabled}`.
- `POST /api/scanner/run`: `{}`; returns 202 and runs in the background, or 409 if a scan is already running.
