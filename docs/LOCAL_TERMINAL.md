# Integrated local research terminal

This is a paper-only development application. Node 22.18+, MySQL 8.4 with a trusted CA and a hostname-matching server certificate are required. Use a private database. Configure QF_DB_HOST, QF_DB_PORT, QF_DB_USER, QF_DB_PASSWORD, QF_DB_NAME, QF_DB_CA_FILE, QF_PASSWORD_HASH, QF_ORIGIN=http://127.0.0.1:4000. Generate the password hash using npm run hash:password with the password on standard input (do not put the password into shell history). Never commit configuration or credentials.

Run npm install, npm run build, npm start. Browse http://127.0.0.1:4000. The server binds loopback only. Do not publish it directly. Sessions are in-memory, single-user, and expire after eight hours. Origin checking, HttpOnly SameSite cookies, bounded login attempts and scrypt password hashing are implemented. TOTP, persistent sessions, audit trail, public proxy verification, dependency lockfiles and security assessment remain pending.

Paper order prices are explicitly manually supplied; no live quotes, broker connection or actual trading. Backtests are limited to 5,000 candles in the browser API. See RESEARCH.md for supported strategy syntax. UI is a functional initial dashboard, not the complete requested 23-page terminal. API integration tests run against disposable MySQL; browser interaction and visual regression are not yet tested.
