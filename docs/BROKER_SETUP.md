# Broker connection workflow (read only)

Official documentation: https://upstox.com/developer/api-documentation/authorize/ ; https://upstox.com/developer/api-documentation/get-token/ ; https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/ ; https://kite.trade/docs/connect/v3/user/ ; https://kite.trade/docs/connect/v3/historical/ .

Register the app and exact callback URL displayed in Connections with the broker. Configure QF_BROKER_ENCRYPTION_KEY as 32 random bytes in hex, on Trading Core only; deploy.sh provisions it. Save the app key/secret via the authenticated dashboard, then authorize through the broker website. The callback validates a single-use state, a SameSite=Lax flow cookie, five-minute expiry, and the originating session. Credentials and tokens are encrypted in MySQL. Broker secrets never go to the AI server. The application records a conservative next cutoff and requires reauthorization after expiry or broker rejection. No login automation or OTP bypass.

Supported reads: profile, funds, holdings, positions, limited historical candles (Upstox NSE cash equity instrument keys; Kite numeric tokens; 1m, 5m, 1d). Historical results can be imported to the research UI. Use only entitled private data. Responses may be rejected when schema or price precision is unsupported. The adapter tests mock provider responses; real broker credentials and end-to-end provider callback are not tested. The system has no live order endpoint or sandbox execution yet. Local disconnect deletes the token, not the broker's external session. No regulatory compliance or actual broker eligibility claim.

## Pasting an access token (optional fallback)

Save the API key and secret first, then use **Upstox access token (optional)** on Connections. Core checks the token with your Upstox profile, stores it encrypted and treats it as expiring at 03:30 IST. Prefer **Authorize with broker** or the automatic login; see [UPSTOX_AUDIT.md](UPSTOX_AUDIT.md) for how Upstox issues the three token types.
