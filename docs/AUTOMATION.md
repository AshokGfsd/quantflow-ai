# Automation control and reporting

The Automation page brings paper automation under one control: pre-checks, **Start All** and **Stop All**, a daily schedule, the daily activity report and notifications. Everything on it acts on paper trading only. Live execution stays locked: Start All has no live operation, and no live-order API route exists.

## Pre-checks

**Run checks** (and every Start All) runs these checks one after another and shows each result as Pass, Warning, Fail or Not applicable, with the reason:

| Check | What it looks at |
| --- | --- |
| Trading Core health | The readiness probe: MySQL and the Redis session store answer within 2.5 seconds. |
| Database and virtual account | The `owner` virtual account exists. |
| AI server | Paired and reachable over the signed link. Not applicable when no AI server is paired. |
| Broker connection | Upstox set up and authorized today. A Warning when only the analytics token is valid, since paper trading needs no order access. |
| Market data permission | Daily login or a valid analytics token. |
| Price feed freshness | Feed state and, during the session, quotes older than 15 seconds. A stopped feed is a Warning because Start All starts it. |
| Strategy validity | Every saved paper assignment points at the current, published, valid revision. |
| Risk limits | Paper risk limits including a daily realized loss limit. |
| Trading mode | Not under emergency stop; new-entry stop shown as a Warning. Always paper. |
| Market calendar | Regular NSE trading day from the verified calendar. Holidays, weekends and special sessions are Warnings (automation waits); an unverified year fails. |
| Paper ledger reconciliation | The ledger matches the recorded fills. |
| Available storage | Free disk on the Trading Core: Warning below 2 GiB or 10%, Fail below 512 MiB. |
| Model readiness | Whether an approved model is installed on Core. Model scores are advisory, so this never blocks. |
| Compliance requirements | Applies to live orders only, which are locked; the first open compliance item is shown for reference. |

## Start All and Stop All

Choose the operations, then **Start All Automation** and confirm. Each operation starts only when none of the checks it depends on fails; the result list says what started and why anything did not.

| Operation | Depends on | What starting it does |
| --- | --- | --- |
| Price feed for automated instruments | Core, market data, calendar | Starts the read-only Upstox quote feed for the paper instruments and open pending orders, keeping anything already watched. Added automatically with paper execution or pending matching. |
| Strategy evaluation and paper execution | Core, database, market data, strategies, risk, mode, calendar, reconciliation, storage | Re-arms the saved paper assignments (strategies, instruments and protection) with the same checks as arming by hand. Instruments must be flat, as before. |
| Pending paper order matching | Core, database, market data, risk, mode, calendar, reconciliation | Arms matching for every open pending order (up to 20) once the feed has connected. |
| Market scanner | Core, market data, calendar | Turns on the saved scanner instruments. |
| News sentiment on the AI server | Core, storage, AI server | Turns on FinBERT classification of stored articles. It sends article text to your AI server, so it is never ticked by default. |
| Background model training | Core, storage, AI server | Re-arms the last continuous candidate research policy from this session. After a restart, set it up again on ML Research. |
| Daily activity reports | Database | Turns the daily report on at its saved time. |

AI market analysis stays on request (AI Opportunities, AI Workspace) and live execution stays locked; both are listed so it is clear Start All does not touch them.

**Stop All Automation** disarms paper execution and pending matching, turns off the scanner, news sentiment and candidate research (keeping its policy for the next start), and stops the price feed only if Start All started it. Daily reports and the archive schedule keep their own settings. **Emergency stop paper and monitoring** remains the stronger action: it also halts the virtual account and turns reports off.

After a Core restart nothing re-arms by itself; press Start All again. Start and stop are recorded as notifications (`AUTOMATION_STARTED`, `AUTOMATION_STOPPED`) and in the audit log.

## Daily schedule

Times are India Standard Time. Jobs are off until you turn them on (**Use the suggested schedule** turns them all on at the plan's times). They run only on regular NSE trading days from the verified calendar; on holidays, weekends, special sessions or an unverified year each enabled job records a Skipped run with the reason. A job whose time passed while Core was down still runs later the same day, up to its cut-off.

| Job | Suggested | Allowed | What it does |
| --- | --- | --- | --- |
| System health verification | 08:30 | 05:00–09:14 | Runs the pre-checks. Any failure is recorded and raises one `AUTOMATION_CHECKS_FAILED` notification that day. |
| Broker authorization verification | 08:35 | 05:00–09:14 | Checks the Upstox login and analytics token; adds the daily login reminder if neither works. |
| Market and strategy preparation | 09:00 | 05:00–09:14 | Re-checks the saved strategies and, while Start All is on, starts the price feed for the day. |
| Market-close workflow | 15:30 | 15:30–23:00 | Reconciles the paper ledger, records open positions and pending orders, and stops a Start All feed for the night when the morning preparation is on to restart it. |
| Model evaluation and research jobs | 20:00 | 15:30–23:00 | Runs the armed candidate research check and counts training jobs finished in the last 24 hours. |

**Run now** runs a job immediately, on any day, and is recorded separately from the scheduled run. Run history keeps 90 days (`scheduled_job_runs`); settings live in `scheduled_jobs`. A run cut short by a restart is marked Failed.

Three daily jobs keep their own settings and are listed under **Set elsewhere**: the Upstox token request (Connections), the daily activity report (below) and the historical archive sync (Archive schedule). The regular session itself (09:15–15:30) is when paper execution, pending matching and the scanner act.

## Daily activity report

The owner may enable a daily **paper activity** report at a configurable Asia/Kolkata time. The API process checks every 30 seconds; the database stores one report per local day and the scheduled run is deduplicated. Manual generation refreshes today's snapshot. Reports count simulated fills and buy/sell notional and record virtual cash at generation, not marked profit or loss.

## Notifications

Notifications include paper fills, pause and resume, emergency stop, report creation, Start All and Stop All, failed morning checks and the health watcher's alerts. They can be acknowledged in the dashboard, and Telegram receives a fixed generic text for each kind (see [notifications](NOTIFICATIONS.md)). Fill notifications are best effort; the transactional paper ledger is authoritative.
