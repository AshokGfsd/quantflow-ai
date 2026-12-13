# Open decisions and recommendations

Five tracker tasks were waiting on the owner. This page gives a recommendation for each, the reasoning, what has been done without needing a decision, and the one thing that does need approval. Nothing here enables live trading.

## QF-074 Upstox MCP connection card

**Recommendation: do not connect QuantFlow to the Upstox MCP server. Add an information card only.**

- Upstox's MCP server is a hosted service for an *AI assistant you use yourself* (Claude, Cursor, VS Code). Upstox documents it as read-only: holdings, orders, positions, mutual funds and funds. It needs an OAuth login each day. [Upstox MCP documentation](https://upstox.com/developer/api-documentation/mcp-integration)
- QuantFlow already reads the same data directly through Upstox's REST API with its own sealed credentials. An MCP layer would add no data and would give a language model a path to the broker account, which the design forbids (the AI side has no broker route, checked on every CI run).
- Done without a decision: the existing "Upstox MCP" card on the Connections page (status "Not available") now says what the Upstox MCP is, that it is read-only, that QuantFlow does not use it, and that it is for an assistant you run yourself. It stores nothing and tests nothing, so it cannot claim a connection that does not exist.
- Approval needed: none. Tell me if you want it removed.

## QF-079 and QF-097 Corporate actions

**Recommendation: no paid or scraped corporate-action feed. Rely on Upstox's adjusted candles, detect the cases where that fails, and re-fetch.**

- Upstox staff state that historical candles are adjusted for corporate actions, for example a 1:1 bonus. [Upstox community](https://community.upstox.com/t/does-upstox-historical-candle-data-v3-api-provides-adjusted-closing-prices/13082) The adjustment is applied after the event. So the weak spot is the archive: candles stored before a split stay unadjusted while newer ones are adjusted, and the series jumps.
- A licensed feed would cost money and add a data licence to manage. Scraping exchange pages is not something to build on.
- Done without a decision: backtests now warn when the candles contain an overnight jump that matches a common split or bonus ratio, naming the dates, and say that results across that date are not trustworthy until the instrument is re-fetched. The check is a heuristic and says so. It does not change prices.
- Approval needed: none. If you later want exact adjustment factors, that is a data-source purchase and a separate decision.

## QF-082 Short selling

**Recommendation: build intraday-only short selling, but only after you confirm three numbers. Do not build delivery shorting.**

- Retail shorting of NSE equities is intraday only: the position must be closed the same day. Overnight shorts are not available to retail cash-segment accounts. A paper engine that allowed them would give results the real account cannot reproduce.
- It changes the ledger: negative positions, proceeds that are not freely spendable, margin held, a forced square-off at 15:15 IST, and the tax export. This is the part that must not be guessed.
- Proposed design, once approved: an `intraday` short flag on strategies; margin blocked as a percentage of the sale value (account setting); automatic square-off at 15:15 IST at the last observed price; shorts refused when the quote is stale; the existing risk limits and the tax export extended to shorts; backtests use the same rules.
- **Approval needed, three values:** (1) the margin percentage to block (brokers publish a per-stock figure; I suggest a conservative flat 25% default, editable), (2) whether to force the square-off at 15:15 IST or at 15:20, (3) whether short selling should stay off by default (recommended: off until you turn it on per account).
- Until then the tracker keeps it as "Needs decision". I have not started it.

## QF-067 Update screen in the dashboard

**Recommendation: keep updates on the command line, and add a one-click "request update" that only writes a flag file, handled by a small host service you install once.**

- Updating from inside the Core container needs control of Docker on the host. Giving the web app that power would turn any bug in it into control of the server, so the design rules it out. That rule should stay.
- The dashboard already shows the running commit, the newest commit and the exact command to run.
- Option: Core writes a request file into a folder shared with the host. A host service you install (a systemd path unit) sees it and runs the existing `./deploy.sh update-core`, which already takes a backup and can roll back. Core never touches Docker. The service accepts only a fast-forward to the commit the dashboard showed.
- **Approval needed:** installing a root-level systemd unit on your Core server is a change to the host's own security. I will not add it without your explicit yes. If you say no, nothing is lost: the command-line update works today.

## QF-001 Stack (not in the list, noted for completeness)

The plan names a different stack. The system is built on Node, React, FastAPI and MySQL, is tested, and has no known problem that the plan's stack would solve. Recommendation: keep it, and treat QF-001 as decided unless you object.

## Summary

| Task | Recommendation | Needs your approval |
| --- | --- | --- |
| QF-074 | Information card only, no connection | No |
| QF-079, QF-097 | Use Upstox adjusted candles, warn on suspected jumps, re-fetch | No |
| QF-082 | Intraday-only shorts with a margin setting | Yes: margin %, square-off time, default off |
| QF-067 | Keep CLI; optional flag-file request handled by a host service | Yes: a root-level host service |
| QF-001 | Keep the current stack | No |
