# UI/UX and bug progress

Source: the owner's bug tracker (86 items, `QuantFlow-Bug-Tracker.xlsx`, 13 Dec 2026). Bug IDs are written `BUG-nnn` here and in the project tracker, because `QF-nnn` is already used by the project tracker.

Status words: **Pending** (not started), **Implemented** (code merged or in a pull request, tests written, not yet verified end to end), **Verified** (its applicable checks ran and passed). Nothing is Verified end to end yet: the browser regression suite runs only in CI. PRs #65 to #78 are merged to main; none is deployed by this work.

The UI redesign brief (liquid glass design system for every page) is a multi-week programme. It is tracked as the last section and starts after the shared pieces that many bugs depend on.

| Bug | Page | Type | Requested change | Status |
| --- | --- | --- | --- | --- |
| BUG-001 | Trading Terminal | Usability bug | List available stocks. Let users filter by name or symbol and select a stock to fill its key automatically. | Implemented (Trading Terminal picker). Needs CI browser run. |
| BUG-002 | Trading Terminal | Enhancement | Upgrade the chart using Apache ECharts. | Pending |
| BUG-003 | Trading Terminal | Enhancement | Use Apache ECharts to update the current candle as live quotes arrive and start a new candle at each interval without a manual refresh. | Pending |
| BUG-004 | Scanner | Enhancement | Suggest matching stocks after each keystroke in a name or symbol. Selecting a suggestion adds its key automatically and keeps earlier selections. | Implemented (Scanner picker, earlier picks kept). Needs CI browser run. |
| BUG-005 | Scanner | Enhancement | Make the Scanner more advanced. | Pending |
| BUG-006 | Paper Orders | Enhancement | Improve the Paper Orders UI and controls so users can easily enter, review and correct order details before submitting. | Pending |
| BUG-007 | Paper Orders | Reported bug | Investigate the failure, fix the cause and show the reason for any failed order in Orders. | Pending |
| BUG-008 | Paper Orders | Enhancement | Automatically show the selected stock’s live market price and use a fresh quote for simulated fills. If unavailable or stale, show a warning and wait for a fresh quote. | Pending |
| BUG-009 | All Pages | UI bug | Show the full company name wherever a stock appears across all pages. Keep instrument keys and stock codes internal. | Partly: names in Orders, the Scanner list and the Terminal picker. Chart titles, Paper Orders, Sandbox, Automation and other pages still show keys. |
| BUG-010 | All Pages | Enhancement | Add advanced features suited to the purpose of each page. | Pending |
| BUG-011 | All Pages | UI/UX | Fully redesign the UI and UX of all 24 pages, including Model Manager. Review each workflow on desktop and mobile for consistent navigation, readable layouts and clear controls. | Pending |
| BUG-012 | Option Chain | Enhancement | Search stocks and indices by name or symbol and select from a dropdown. | Pending |
| BUG-013 | Option Chain | Enhancement | List available expiries for the selected underlying and default to the nearest listed expiry. | Pending |
| BUG-014 | Option Chain | Enhancement | Highlight the strike nearest to the underlying price automatically. | Pending |
| BUG-015 | Option Chain | Enhancement | Visualize changes in call and put open interest by strike. | Pending |
| BUG-016 | Option Chain | Enhancement | Compare call and put volume side by side at each strike. | Pending |
| BUG-017 | Option Chain | Enhancement | Calculate and display the max pain strike for the selected expiry. | Pending |
| BUG-018 | Option Chain | Enhancement | Refresh the option chain automatically and show quote timestamps and stale data warnings. | Pending |
| BUG-019 | Option Chain | Enhancement | Visualize estimated support and resistance levels alongside strike prices. | Pending |
| BUG-020 | Option Chain | Enhancement | Compare delta, gamma, theta and vega across strikes for calls and puts. | Pending |
| BUG-021 | Strategies | Enhancement | Show plain-language labels such as “crosses above” instead of crossAbove and “greater than” instead of gt. | Implemented in PR (plain operator labels); unverified until browser tests pass |
| BUG-022 | Strategies | Enhancement | Enter and display prices and maximum order value in rupees. Convert to paise internally. | Implemented in PR: price constants and max order value in rupees; unverified until browser tests pass |
| BUG-023 | Strategies | Enhancement | Show a plain-language summary of entry, exit and risk rules before saving the draft. | Pending |
| BUG-024 | Strategies | Enhancement | Add a selectable SMC strategy to the builder. Use the attached RangeMap indicator (Pasted text(6).txt) as a reference for opening ranges, breakouts, retests and supply/demand zones. | Pending |
| BUG-025 | Backtesting | Enhancement | Select a saved strategy version or an educational template directly. Keep JSON as an advanced option. | Pending |
| BUG-026 | Backtesting | Investigation | Check AI server pairing and archive connectivity. Show the specific cause and offer a retry. | Pending |
| BUG-027 | Backtesting | Enhancement | Offer direct broker history fetch inside Backtesting. Connections already has a fetch and Import to backtest option. | Pending |
| BUG-028 | Backtesting | Enhancement | Accept capital and fixed charges in rupees and convert to paise internally. | Partly implemented: brokerage and DP charges in rupees (RupeeInput). Capital still in paise; unverified in browser |
| BUG-029 | Portfolio Research | Enhancement | Replace manual JSON with a visual portfolio builder. Search and select stocks, choose strategies, set risk limits and dates, load candles automatically, then preview and run the test without writing JSON. | Pending |
| BUG-030 | Portfolio Research | Enhancement | Fetch historical candles for all selected stocks over a common period and flag missing timestamps before running. | Pending |
| BUG-031 | Portfolio Research | Enhancement | Accept and display capital, costs and daily buy limits in rupees. | Partly implemented: cost fields shared with backtest take rupees. Capital and daily limits still paise |
| BUG-032 | Portfolio Research | Enhancement | Offer a working two-stock example with clearly labeled sample data and show validation errors per series. | Pending |
| BUG-033 | Risk & Research | UI bug | Initialize the dropdown with the active cost model and mark unsaved changes. | Pending |
| BUG-034 | Risk & Research | Enhancement | Show and accept charges, risk limits and reconciled values in rupees. | Partly implemented: charge fields take rupees via the shared cost fields; risk limits still in paise |
| BUG-035 | Risk & Research | Enhancement | Show which limits are active, current usage and what would block the next paper buy. | Pending |
| BUG-036 | Risk & Research | Enhancement | Link to Strategies and explain how to publish a paper strategy and return to the scanner. | Pending |
| BUG-037 | News | Enhancement | Search and select companies by name with autocomplete, or load a saved watchlist. | Pending |
| BUG-038 | News | Enhancement | Add a validated Tamil sentiment model and label the language and model used. | Pending |
| BUG-039 | News | Enhancement | Import a report file with a picker, validate it and preview matched articles before applying results. | Pending |
| BUG-040 | News | Enhancement | Add headline search and date filters within the available news window. | Pending |
| BUG-041 | News | Enhancement | Match each story to the correct company, group duplicate reports, show the latest updates first and flag stale feeds. Show the original source and publication time. | Pending |
| BUG-042 | News | Enhancement | Redesign the feed with a watchlist view, event categories, automatic refresh and a clear last-updated indicator. | Pending |
| BUG-043 | AI Workspace | Investigation | Investigate intermittent inference failures with qwen3.5:4b. Test both first and repeated requests. | Pending |
| BUG-044 | AI Workspace | Enhancement | Distinguish gateway connectivity from model readiness. Show the failure reason when known and offer a retry with the retained question. | Pending |
| BUG-045 | AI Workspace | UI/UX | Show which prior messages and research context will be sent for the next question. | Pending |
| BUG-046 | AI Workspace | Model quality | Test explanations against examples that distinguish current decline from a prior peak and the largest peak-to-trough decline. | Pending |
| BUG-047 | AI Opportunities | Enhancement | Show the number ranked, such as 1 of 1, and link to Scanner to add more stocks. | Implemented in PR ("#1 of N"); unverified until browser tests pass |
| BUG-048 | AI Opportunities | Enhancement | Show the last completed candle timestamp next to the close and flag stale data. | Pending |
| BUG-049 | AI Opportunities | Enhancement | Explain the missing prerequisites beside each disabled action, including consent and the number of results needed. | Pending |
| BUG-050 | AI Opportunities | Enhancement | Allow users to select two or three companies and compare scores side by side without sending data to AI. | Pending |
| BUG-051 | Model Manager | Enhancement | Show available disk space and estimated storage requirements before model downloads. | Pending |
| BUG-052 | Model Manager | Enhancement | Display active context length, reply limit and timeout beside each input. Distinguish defaults from saved overrides. | Pending |
| BUG-053 | Model Manager | Enhancement | Compare past runs by model, timestamp and settings. Label Tamil script percentage separately from answer quality. | Pending |
| BUG-054 | Model Manager | UI/UX | Redesign the entire Model Manager experience, including server status, model actions, benchmark results and settings on desktop and mobile. | Pending |
| BUG-055 | ML Research | Investigation | Check the private ML service and report the specific cause of the failed status request. | Pending |
| BUG-056 | ML Research | Investigation | Verify archive access. Distinguish a failed request from an empty archive and show how to recover. | Pending |
| BUG-057 | ML Research | UI/UX | Show independent status, last successful check and retry actions for worker, archive and training history. | Pending |
| BUG-058 | ML Research | UI/UX | Guide users through dataset selection, candle count validation, training, review, approval and monitoring on desktop and mobile. | Pending |
| BUG-059 | Automation | UI/UX | Label previous results with their check time and distinguish them from current readiness. | Pending |
| BUG-060 | Automation | UI bug | Link directly to the paper entry risk controls in Risk & Research. | Pending |
| BUG-061 | Automation | Enhancement | Guide users through selecting a published paper strategy and instrument, with a preview before activation. | Pending |
| BUG-062 | Automation | UI/UX | Redesign Automation with a clear summary of running jobs, blocked operations and next actions. Keep emergency controls easy to find. | Pending |
| BUG-063 | Connections | Investigation | Show the archive check result, timestamp and next step beside the button, separate from broker authorization. | Pending |
| BUG-064 | Connections | Enhancement | Support search by company name or symbol with selectable suggestions. | Pending |
| BUG-065 | Connections | Enhancement | Show the login expiry and feed status together with a link to Market Watch. | Pending |
| BUG-066 | Connections | UI/UX | Group integration status, authorization, read-only data and historical imports into clear sections with guided setup. | Pending |
| BUG-067 | Cluster | Investigation | Check storage usage by directory and flag low space before downloads, updates and archive sync. | Pending |
| BUG-068 | Cluster | Investigation | Verify whether a backup exists and surface the latest successful backup and restore test. | Pending |
| BUG-069 | Cluster | Investigation | Check the ML endpoint separately from gateway heartbeats and distinguish idle from unavailable. | Pending |
| BUG-070 | Cluster | UI/UX | Show storage alerts, backup status, service health and latency trends together. Separate maintenance actions from monitoring. | Pending |
| BUG-071 | Settings | UI/UX | Group related controls into sections with navigation and visible unsaved changes. | Pending |
| BUG-072 | Settings | Enhancement | Preview affected positions and pending orders before confirming a reset. | Pending |
| BUG-073 | Settings | Enhancement | Preview record counts and date ranges before removing old records. | Pending |
| BUG-074 | Settings | Enhancement | Show a guided setup and verification flow for optional two-factor sign-in. | Pending |
| BUG-075 | Sandbox | Enhancement | Offer company search and selectable suggestions for sandbox orders. | Pending |
| BUG-076 | Sandbox | Enhancement | Accept rupees, convert to paise internally and preview the total order value. | Partly implemented: limit price takes rupees. Total-value preview not yet built; unverified in browser |
| BUG-077 | Sandbox | UI/UX | Explain why the list is empty and disable submission until an eligible command is selected. | Pending |
| BUG-078 | Sandbox | UI/UX | Show a test order preview and a searchable journal with clear distinctions between a receipt and a confirmed fill. | Pending |
| BUG-079 | System | UI/UX | Show supported features and current state side by side, including the stopped feed. | Pending |
| BUG-080 | System | Enhancement | Display last refresh time and trends for Core memory, database latency and AI response time. | Pending |
| BUG-081 | System | Enhancement | Show separate checks for model inference, archive and research worker with direct links to diagnostics. | Pending |
| BUG-082 | System | UI/UX | Group metrics by service, explain units and link to Cluster for storage and backup details. | Pending |
| BUG-083 | Live Trading | UI/UX | Show insufficient history separately from the non-negative P&L check. | Pending |
| BUG-084 | Live Trading | UI/UX | Show broker expiry in IST with a time zone label. | Pending |
| BUG-085 | Live Trading | Enhancement | Show remaining trading days and closed trades alongside current and required totals. | Pending |
| BUG-086 | Live Trading | UI/UX | Separate user settings from unavailable platform features. Highlight that passing checks cannot enable real orders. | Pending |

## UI redesign brief (UI-001)

| Part | Status |
| --- | --- |
| Design tokens and Smoked glass theme (`glass.css`, Settings > Appearance) | Implemented; contrast unit test passes; browser check added, runs in CI only |
| `docs/DESIGN-SYSTEM.md` | Written |
| Glass components: GlassSurface, LiquidTabs, LiquidCopy (`apps/web/src/glass/`) | Merged (#78); unit tests and local render pass; browser checks run in CI |
| More glass components and spring motion | Pending |
| Page-by-page redesign | Pending |
| zerowing.in PRISM and OPTIC analysis | Partly: PRISM page read as text only; interaction behaviour not assessed; OPTIC not read |
| Screenshots and Core Web Vitals | Pending (no measurements taken) |
| `UI-UX-TEST-REPORT.md` | Written (what ran, what did not) |
| `UI-UX-AUDIT.md`, `INTERACTION-GUIDELINES.md` | Written (guidelines list the controls not built yet) |
