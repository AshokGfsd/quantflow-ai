# Owner account and interface settings

QuantFlow has one owner account. Migration 043 records it in `users` (role `OWNER`, when it was created, the last sign-in). It also keeps its interface settings in `user_settings`, so they follow the owner to another browser.

- **Stored settings:** theme, whether AI conversations are saved, whether the chat remembers recent exchanges, a default model name and a start tab. Only these keys with valid values are accepted (`POST /api/user/settings`). Anything else, including anything that looks like a credential, is refused.
- **Not stored here:** the password hash and the authenticator secret stay in `config.env` on the Trading Core.
- `GET /api/user` returns the account and its settings. Settings → Sign-in and security shows when the account was created and the last sign-in.
- The browser still keeps a local copy of the theme so the page paints in the right colours before sign-in.
