# Integrations

The top of **Connections** lists every third-party service QuantFlow can use (master plan §10). Each card shows:
- its live status: Connected, Partly connected, Not connected, Not available or Error;
- what it can do, and its limits;
- token expiry and the last successful check, where there is one;
- what to do next when it is not connected.

`GET /api/integrations` returns the same cards. `POST /api/integrations/:id/test` runs a test where the service has one.

| Service | Status comes from | Test |
| --- | --- | --- |
| Upstox | Broker connection (official OAuth); Partly connected when only the analytics token is valid | Connect opens Broker connections |
| Zerodha | Broker connection (Kite Connect login) | Connect opens Broker connections |
| Upstox market feed | Feed state | — |
| Upstox historical API | Daily login or analytics token, with expiry | — |
| Upstox sandbox | Sandbox token stored | — |
| Upstox MCP | Not available in this release; the AI gets read-only context from Core and never reaches order APIs | — |
| Ollama | AI server pairing and reachability, installed models | Signed status request |
| Hugging Face | FinBERT weights present on the AI server | FinBERT worker status |
| Telegram | Settings → Notifications | Sends the test message |
| GitHub | The commit this Core was built from; updates run on the servers with a read-only deploy key | — |
| Instabox | Public URLs in `QF_ORIGIN` / `QF_AI_ORIGIN` | Fetches `/api/health` and the gateway's `/health` through the public URLs, as a visitor would, with certificate checks and no redirects |

No credentials are stored for GitHub or Hugging Face. Updates and model files are handled on the servers themselves. The Instabox result (and the time of the last success) is kept in memory until Core restarts.
