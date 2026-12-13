# AI connection setup — research only

Trading Core must have an operator-configured HTTPS origin (QF_AI_ORIGIN, no path) and a random 32-byte hex AES key (QF_AI_ENCRYPTION_KEY). The origin is never accepted from an unauthenticated browser or user-provided API payload. The HTTPS client verifies the remote certificate and refuses redirects. Use a dedicated trusted domain and Instabox HTTPS publishing only after validating the proxy. No VPN is needed.

On AI server, set QF_AI_STATE_FILE to a SQLite file inside a private 0700 directory. Set QF_AI_MODELS to a comma-separated list of allowed installed Ollama models. Run one worker using the gateway from_env factory with a private bind address. Ollama stays loopback only. From that same AI service environment, run python pairing.py issue to obtain a high-entropy code valid for five minutes. Enter that code in AI Workspace on Trading Core. Pairing rotates the remote machine key, uses a durable one-time code with five failed attempts, and encrypts the Trading Core credential in MySQL. A failed network response may consume a code; issue a fresh one. Run python pairing.py revoke on AI server to invalidate pairing. Local disconnect removes the Trading Core credential only.

Signed model listing, lifecycle controls, strategy generation and chat use timestamp, body hash and nonce HMAC; SQLite nonce protection survives restart. Pairing state file holds scoped machine key and must stay private. Use the proxy to enforce request/time limits. The AI server cannot execute trades. The UI supports model inventory, load/unload and a four-probe benchmark (see AI_GATEWAY.md). AI strategy candidates are validated on the Core and may be saved only as unpublished drafts. Model downloads remain an explicit installer operation. No real model benchmark, hardware benchmark, live server verification, or broker-data access by the AI gateway is claimed. Full public endpoint and actual two-server tests are still required.

## Short-lived request credentials and key rotation

No long-lived bearer token crosses the network after pairing. Each request carries an HMAC-SHA256 signature over the method, path, a timestamp, a random nonce and the body hash. The gateway accepts it only inside a short time window and only once (nonces persist across restarts). Pairing codes are single use and expire after five minutes.

The pairing key itself can be rotated from **AI Workspace → Connection → Pairing security**:

1. Core asks the gateway for a new key (`POST /v1/pairing/rotate`, signed with the current key). The gateway keeps the new key pending and accepts both keys meanwhile.
2. Core saves the new key, encrypted, before going further, so it is never left without a working key.
3. Core confirms with a request signed by the new key (`POST /v1/pairing/confirm`). The gateway then promotes the new key, and the old one stops working.

If the confirmation fails, the new key keeps working while the rotation is pending, and **Confirm rotation** finishes it later. Core shows how old the key is and recommends rotating after 90 days.

## Pairing audit log

The gateway records pairing events in its private state file (`pairing_events`, the last 500):
- code issued;
- paired;
- failed attempts and lockout after five;
- revoked;
- rotation started and rotation completed;
- requests rejected for a bad signature.

Rejected-signature and lockout events are recorded at most once a minute each. Core reads the log over the signed link (`GET /v1/pairing/events`) and shows it under Pairing security. Core also records `AI_PAIRED`, `AI_DISCONNECTED`, `AI_KEY_ROTATED` and `AI_KEY_ROTATION_PENDING` in its own security events (Settings → Sign-in and security).
