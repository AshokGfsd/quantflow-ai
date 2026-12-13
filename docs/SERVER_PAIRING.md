# Pairing the two servers

QuantFlow runs on two machines. **Trading Core** holds the dashboard, the API, MySQL, Redis, the broker connection and the paper ledger. **AI Intelligence** holds the model service (Ollama), the AI gateway and the research worker. They talk over HTTPS only. The AI server never receives broker credentials and cannot place orders.

This page is the overview. The step-by-step procedure, key rotation and audit log are in `AI_PAIRING.md`, and installation is in `INSTALLATION.md`.

## Order of work

1. Install the AI server first (`bash deploy.sh`, choose AI Intelligence) and put an HTTPS proxy in front of the gateway. Ollama, MySQL and Redis stay on loopback and are never published.
2. Install Core. Set `QF_AI_ORIGIN` to the AI server's HTTPS address and `QF_AI_ENCRYPTION_KEY` to 32 random bytes in hex.
3. On the AI server run the pairing helper to get a single-use pairing code, valid for a short time.
4. In **AI Workspace → Connection**, paste the code. Core exchanges it for a scoped key and stores it encrypted.
5. Check with `bash deploy.sh verify-core` on Core and `bash deploy.sh verify-ai --public-origin https://YOUR-AI-HOST` on the AI server.

## What the pairing guarantees

- Every request is signed with HMAC-SHA256 over the method, path, a timestamp, a random nonce and the body hash. Nonces are stored in SQLite, so a replay fails after a restart.
- The pairing code is single use and locks out after five failed attempts.
- The key can be rotated without downtime, and Core recommends it after 90 days.
- Core refuses redirects and checks the AI server's certificate.
- The gateway offers only the documented paths. A new path needs an entry on both sides' allowlists and a test (`AI_GATEWAY.md`).

## What has not been shown

- The checks above are tested against a local gateway and mocked HTTPS in CI. `STATUS.md` records that the owner's AI host once answered a real Qwen3.5 request. A full pairing across the two real machines and a public proxy has not been re-run for this version.
- Network-level controls (firewall, proxy request limits) are outside the code. Set them on the servers.
