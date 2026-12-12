# Automatic Upstox login

Upstox access tokens expire at 03:30 IST every day. Instead of logging in through the browser each morning, Core can use Upstox's **access token request**:

1. Core calls `POST /v3/login/auth/token/request/{api key}` with the app's API secret.
2. Upstox asks you to approve the login in the Upstox app or on WhatsApp.
3. After you approve, Upstox posts the token to the app's **notifier webhook URL**.

## Setup

1. **Create the URL.** In **Connections → Automatic Upstox login**, choose **Create notifier webhook URL**. Core creates a URL with a 256-bit secret in it, for example `https://your-core/api/brokers/upstox/token-webhook/<secret>`.
2. **Register it with Upstox.** In Upstox Developer → My Apps → your app, set that URL as the notifier webhook. Core must be reachable at it over HTTPS through your reverse proxy.
3. **Turn on the schedule (optional).** Tick **Request the Upstox login automatically on trading days** and choose a time (05:00–14:59 IST).
   - On NSE trading days, if Upstox isn't authorized by then, Core sends one request and a `BROKER_TOKEN_REQUESTED` Telegram message.
   - **Request login now** sends one at any time.
   - If Upstox reports a different notifier URL for the app, the page says so.

## Why a delivery is trusted

Upstox does not sign these webhook calls, so Core accepts a token only if **all** of the following hold:

- **Secret URL:** it arrives on the secret URL (compared in constant time). **Replace webhook URL** issues a new one; the old one stops working.
- **Outstanding request:** a request Core made is outstanding. Each request is consumed by the first accepted delivery, so a replay is refused.
- **Same app:** `client_id` is this app's API key, `message_type` is `access_token`, and the fields are well-formed.
- **Same user:** the token works (Core reads `/v2/user/profile` with it), belongs to the `user_id` in the payload, and to the same Upstox user as earlier logins. The user is learned at the first browser or webhook login.

An accepted token is encrypted like a browser-login token and expires at the time Upstox states, but never later than 03:30 IST. A `BROKER_AUTHORIZED` event is recorded.

**Failures:** every failed delivery gets the same `400` answer, with no detail. The webhook is the only Core endpoint that accepts a POST without the dashboard's origin; it takes at most 8 KB of JSON.
