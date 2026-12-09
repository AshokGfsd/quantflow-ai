# Security policy

QuantFlow AI is a private paper/research terminal, not a certified production financial service. No live order endpoint is enabled.

## Owner authentication

Use a long unique administrator password, verified HTTPS forwarding and a single operator. Registration is disabled. Sessions are random opaque tokens with SHA-256 server-side hashes, HttpOnly/SameSite=Strict cookies, Secure/__Host- flags on HTTPS, expiry and revocation. The configured origin and JSON content type are required on mutations. Five failed login attempts trigger a ten-minute global lockout, stored in Redis when configured (single-process fallback is memory-only). This deliberately favors blocking over trusting a proxy-supplied IP. Do not expose an unaudited public endpoint.

Optional authenticator TOTP: generate a 160-bit random secret **locally on a trusted device** as 32 uppercase base32 characters. Provision your authenticator app and add QF_TOTP_SECRET to the private core config, not source control. Recreate the core container. The login form then requires a six-digit TOTP; server checks adjacent 30-second steps and Redis atomically rejects a previously consumed step. Maintain accurate clock synchronization and an offline copy of the seed. Changing/removing the seed requires private host access and service restart. Session-token hashes are bound to the configured password hash and TOTP seed; changing either invalidates previous sessions after restart. The seed is included in encrypted core backups, so protect the backup identity. Never share it in chat or logs.

## Secrets and transport

Use only official broker authorization; encrypted broker/AI credentials stay on Trading Core. Database TLS verifies its trusted certificate. The AI machine has research-only access. Pairing uses one-time codes and HMAC replay protection. Do not publish internal ports, expose config files, or share credentials with AI. The current runtime database user still has broad DML privileges; further least-privilege and host/proxy assessment is required.

## Reporting issues

Report issues privately to the repository owner. Do not post secrets or account data. Preserve logs with credentials redacted, commit hash, affected workflow, and reproduction using disposable paper fixtures.

## Verification and residual risk

CI includes database, auth, replay, browser, and restore tests. npm lockfile and runtime vulnerability audit are present. CI is not a penetration test, regulatory certification or proof of actual server/provider security. Python transitive dependency and image digest pinning, independent threat-model review, host firewall/proxy validation, backup rotation, production performance and actual broker tests remain outstanding.
