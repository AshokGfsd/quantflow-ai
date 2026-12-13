# Upstox integration audit

Audited 13 December 2026 against the official Upstox API documentation and against what is running on the Trading Core. No secret appears here: only lengths, prefixes and booleans were printed from the server.

## What the official documentation says about `UDAPI100068`

The error text is "Check your 'client_id' and 'redirect_uri'; one or both are incorrect." The official [Authorize](https://upstox.com/developer/api-documentation/authorize) page defines both: `client_id` is the API key obtained during app generation, and `redirect_uri` must match the URL provided during app generation. The code itself is not listed on the official pages. Upstox staff explain it on their [community forum](https://community.upstox.com/t/unable-to-authenticate-using-oauth-2-0/2962) as the `client_id` or `redirect_uri` not matching the app that was set up.

## Comparison

| Area | Official requirement | Our implementation | Status | Issue | Fix |
| --- | --- | --- | --- | --- | --- |
| Authorization endpoint | `GET https://api.upstox.com/v2/login/authorization/dialog` ([Authentication](https://upstox.com/developer/api-documentation/authentication)) | Same host and path (`adapters.mjs` `authUrl`) | Compliant | None | None |
| Authorize parameters | `client_id`, `redirect_uri`, `response_type=code` required; `state` optional and returned unchanged | All four sent; `state` is 32 random bytes, hashed in MySQL, single use, 5-minute expiry | Compliant | None | None |
| Redirect encoding | The sample percent-encodes the URL; no other rule is published | `URLSearchParams` produces `https%3A%2F%2F…%2Fapi%2Fbrokers%2Fupstox%2Fcallback` (printed from the server) | Compliant | None | None |
| Redirect URI match | Must equal the URL registered on the app | `QF_ORIGIN` + `/api/brokers/upstox/callback`: https, no port, no trailing slash. The same value is shown in the dashboard and reused in the token exchange. Frontend, API and server read one setting | Compliant on our side | Cannot be compared with Upstox's copy from here | Core now says exactly which URL to register when Upstox refuses it |
| Redirect URL extension | Redirect URLs ending in `.php` or similar may be blocked | Ends in `/callback` | Compliant | None | None |
| API key format | Not defined. Examples are UUIDs but no format rule is published | 1 to 256 characters of `A-Za-z0-9_.-`; the saved key is 36 characters | Compliant | The first version of PR #69 required a UUID. That is not documented | UUID rule removed |
| API secret format | Not defined | 1 to 1024 characters, no control characters | Compliant | None | None |
| Access token format | Not defined | Accepted up to 4096 characters, no whitespace | Compliant | None | None |
| Token exchange | `POST https://api.upstox.com/v2/login/authorization/token`, headers `accept: application/json` and `Content-Type: application/x-www-form-urlencoded`, form body `code`, `client_id`, `client_secret`, `redirect_uri`, `grant_type=authorization_code` ([Get token](https://upstox.com/developer/api-documentation/get-token)) | Same endpoint, headers and body; the same redirect string as step one | Compliant | None | None |
| Token response | `access_token` plus profile fields and `extended_token` | Reads `access_token`, ignores the rest | Compliant | None | None |
| Token expiry | The access token is valid until 3:30 AM the following day, whenever it was generated ([Get token](https://upstox.com/developer/api-documentation/get-token)); the authorization code is single use | Treated as expiring at 03:30 IST daily; a 401 also marks the token expired | Compliant | None | None |
| Session management | Logout is a `DELETE` that ends the session ([Login overview](https://upstox.com/developer/api-documentation/login)) | Local disconnect removes the stored token only; the dashboard says to revoke the session at Upstox | Compliant, limit stated | None | None |
| Analytics token | One year, read-only, GET only, generated in the Apps page; account categories need a whitelisted static IP ([Analytics token](https://upstox.com/developer/api-documentation/analytics-token)) | Stored encrypted with its expiry; used for market data only | Compliant | None | None |
| Sandbox token | Generated in the Sandbox section, valid 30 days, order endpoints only ([Sandbox](https://upstox.com/developer/api-documentation/sandbox)) | Separate sealed credential, order endpoints only | Compliant | None | None |
| API versions | Authorize and token are v2 | v2 login and token; funds v3; holdings and positions v2 | Compliant | None | None |
| Credential storage | Not specified by Upstox | AES-256-GCM bound to the provider and a per-save id; column `VARBINARY(4096)`; decrypts to the full 36-character key with nothing truncated | Compliant | None | None |
| Server configuration | n/a | `QF_ORIGIN` is `https://4000-agrf3ejdynnfk2agjd45ouh65y.instabox.tech`; the broker encryption key is set; Core runs Node 22 | Compliant | None | None |

## What was wrong

1. **Earlier, in our storage (bug; you have since re-saved):** the API key field held a 256-character login token and the secret field held a 36-character value. That sent a token as `client_id`, which Upstox cannot match. Our form accepted it because the only checks were character set and length.
2. **Now:** the saved key is 36 characters, the redirect URL is built exactly as the documentation describes, and a request made from the server with the stored values still returns `UDAPI100068` with HTTP 401. Nothing we send differs from the documentation. By the documented meaning of the error, Upstox is not matching the key and the redirect URL as a pair. Only Upstox's console can show which of the two differs, so I cannot name the exact value from here.

## What changed in the code

- The 36-character UUID rule that PR #69 first added is removed, because no official page defines a key format.
- When the owner clicks Authorize, Core asks Upstox's authorization endpoint first. Only an explicit `UDAPI100068` answer becomes a message, and it names the exact redirect URL to register. A normal login page, any other answer or a network failure lets the login go ahead, so this cannot block a working setup.
- Tests: a unit test for the check, and a MySQL integration test that the message appears, never contains the key, and that other answers do not block the login.

## What is still unverified

The login steps after Upstox's own login page were not run, because they need your Upstox login and an accepted redirect URL. The new check runs only after the change is deployed to the Core, and nothing was deployed.

## The three token types, and why there is no access-token input

| Token | How Upstox issues it | Validity | What it can do | In QuantFlow |
| --- | --- | --- | --- | --- |
| Access token | Only by logging in: the OAuth code exchange or the TOTP and PIN login ([Get token](https://upstox.com/developer/api-documentation/get-token)), or the user-approved [Access token request](https://upstox.com/developer/api-documentation/access-token-request) that Upstox delivers to a notifier webhook | Until 3:30 AM the next day | Account data and, for other apps, orders | Created and sealed by Core after the OAuth callback, or by the automatic login. Never typed in |
| Analytics token | Generated by the owner in the Apps page, no login flow ([Analytics token](https://upstox.com/developer/api-documentation/analytics-token)) | One year | Read-only GET; market data works without a static IP | Pasted into the "Upstox analytics token" box with its expiry; sealed |
| Sandbox token | Generated in the Sandbox section ([Sandbox](https://upstox.com/developer/api-documentation/sandbox)) | 30 days | Sandbox order endpoints only | Pasted into the sandbox box; sealed |

**Update, 13 December 2026:** at the owner's request an optional access-token field was added (see below). The paragraphs that follow explain why it was not there originally.

**Is the missing access-token input intentional?** Yes, but the reason was never written down, which is a documentation gap and is closed here. The pages I read describe no place in the Upstox console where an owner can copy a live access token. The documented ways to get one are the three logins above, and QuantFlow supports two of them (OAuth, and the automatic request with a notifier webhook). The third, TOTP and PIN, would need the owner's PIN stored on the server, which the design does not allow.

**Could a pasted token work?** Technically a bearer token is just a string, but I did not build it: a pasted token would still have to come from one of the same logins, Upstox staff say a new token invalidates the earlier ones ([community answer](https://community.upstox.com/t/upstox-api-access-token/8942)), so pasting one can silently break the token Core is holding, and it adds a daily secret to handle by hand. The input that does exist for long-lived, manually generated access is the analytics token, which Upstox officially issues for exactly this and which covers market data.

**Both together?** OAuth and the automatic request already coexist, and the analytics token works alongside either.

## Access token request test (13 December 2026, run from the Trading Core with the owner's approval)

Request: `POST /v3/login/auth/token/request/{client_id}` with the saved key and secret, as on the [official page](https://upstox.com/developer/api-documentation/access-token-request).

| Result | Meaning |
| --- | --- |
| HTTP 400, `UDAPI1123`, message "Invalid notifier url" | Upstox recognised the key and secret as a pair, because a wrong key or secret returns `UDAPI100069` on the same endpoint. What it refused is the app's **notifier URL**, which is not set in the Upstox app. No approval notification was sent. |

This is strong evidence, not proof, that the saved key and secret are valid independently of the redirect URL. Upstox does not publish the order in which it checks them.

Not tested, and why: the notifier webhook, automatic token generation and the daily-expiry handling of that flow need the notifier URL registered on the Upstox app first. The webhook receiver, the payload checks, the sealed storage and the expiry logic are covered by the existing unit and MySQL tests, not by a live Upstox run.

**Owner action for the notifier test:** in Connections, under Automatic Upstox login, click **Create notifier webhook URL**, copy the URL, paste it into the **Notifier webhook URL** field of the same Upstox app in the developer console, save, then use **Request now**.

## Optional pasted access token (added)

Connections now has "Upstox access token (optional)". It needs the app key and secret to be saved first. A pasted token is checked against `GET /v2/user/profile`, stored sealed on Core with the same binding as a token from the OAuth callback, and treated as expiring at the next 03:30 IST, the documented limit. A token Upstox rejects is never stored, and the token never appears in a response or a message. OAuth and the approved token request are unchanged. The field is a fallback, not an officially documented Upstox feature: Upstox describes no console page that issues a live access token, so the token must come from one of its logins, and issuing a new token may end an earlier one.
