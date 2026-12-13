# Database

MySQL 8 on Trading Core only. The AI server has no database. Forty-five migrations live in `database/migrations/` and are applied in order by `packages/paper-store/migrate.mjs` (the `migrationNames` list). Files are split on `;`, so a migration must not contain a semicolon inside a string or a procedure body.

## Rules

- Add a migration as a new numbered file and add its name to `migrationNames`. Never edit one that has been applied.
- Money is stored as integer paise, never as floating point.
- The application connects over TLS with a dedicated account. See `DB_TLS_ROTATION.md`.
- Backups and restores are described in `BACKUP_RESTORE.md`. Retention windows are stored in `data_retention` (migration 040).
- Broker tokens and the AI key are stored encrypted (`QF_BROKER_ENCRYPTION_KEY`, `QF_AI_ENCRYPTION_KEY`), not as plain text. The Telegram token is also stored sealed.

## Tables by migration

Read from the `CREATE TABLE` statements. A blank entry means that migration alters existing tables only.

| Migration | Tables created |
| --- | --- |
| `001_paper` | `paper_accounts`, `paper_positions`, `paper_fills` |
| `002_strategy_library` | `strategy_library`, `strategy_revisions`, `strategy_audit` |
| `003_ai_connections` | `ai_connections` |
| `004_brokers` | `broker_connections`, `broker_oauth` |
| `005_risk_research` | `paper_risk_limits`, `research_scans` |
| `006_sandbox_news` | `sandbox_credentials`, `sandbox_commands`, `news_articles` |
| `007_automation` | `automation_preferences`, `automation_reports`, `automation_events` |
| `008_telegram` | `telegram_delivery` |
| `009_news_sentiment` | `news_sentiment` |
| `010_paper_accounting` | `paper_fill_sequence`, `paper_daily_loss_limits` |
| `011_paper_runner` | `paper_auto_config`, `paper_auto_decisions` |
| `012_backtest_runs` | `backtest_quota`, `backtest_runs` |
| `013_watchlists` | `watchlist_guard`, `watchlists`, `watchlist_items` |
| `014_paper_fill_costs` | `paper_fill_costs` |
| `015_paper_auto_baskets` | `paper_auto_instruments` |
| `016_paper_pending` | `paper_pending_orders`, `paper_pending_fills` |
| `017_paper_portfolio_limits` | `paper_portfolio_limits` |
| `018_sentiment_provenance` | (alters existing tables) |
| `019_independent_paper_assignments` | `paper_auto_assignments` |
| `020_paper_auto_protection` | `paper_auto_protection` |
| `021_archive_sync` | `archive_sync_preferences`, `archive_sync_runs` |
| `022_exchange_calendar` | `exchange_calendar_days`, `exchange_calendar_syncs` |
| `023_paper_daily_marked_loss` | `paper_daily_marked_loss_limits` |
| `024_paper_entry_controls` | `paper_entry_controls` |
| `025_paper_entry_stops` | `paper_entry_stops` |
| `026_paper_cost_model` | `paper_cost_models`, `paper_fill_charges` |
| `027_core_ml_models` | `core_ml_models` |
| `028_decision_records` | (alters existing tables) |
| `029_compliance_settings` | `compliance_settings` |
| `030_broker_token_automation` | `broker_token_automation` |
| `031_broker_analytics_tokens` | `broker_analytics_tokens` |
| `032_strategy_audit_actions` | (alters existing tables) |
| `033_audit_and_security_events` | `security_events`, `audit_log` |
| `034_scheduled_jobs` | `scheduled_jobs`, `scheduled_job_runs` |
| `035_telegram_settings` | `telegram_settings` |
| `036_paper_account_resets` | `paper_account_resets` |
| `037_strategy_states` | (alters existing tables) |
| `038_ai_conversations` | `ai_conversations`, `ai_conversation_turns` |
| `039_ai_key_rotation` | (alters existing tables) |
| `040_data_retention` | `data_retention` |
| `041_nodes_health_backups` | `server_nodes`, `service_health`, `backup_records` |
| `042_instruments_model_registry` | `instruments`, `core_ml_model_registry` |
| `043_users` | `users`, `user_settings` |
| `044_news_feeds` | `news_feeds` |
| `045_model_paper_check` | `core_ml_paper_predictions` |

## Where each area lives

- Paper trading: 001, 010, 014, 016, 017, 023 to 026, 036.
- Automation and strategies: 002, 007, 011, 015, 019, 020, 034, 037.
- Research and backtests: 005, 012, 021, 027, 042, 045.
- News and sentiment: 006, 009, 018, 044.
- Brokers and tokens: 004, 030, 031.
- AI: 003, 038, 039.
- Security, audit and settings: 029, 033, 035, 040, 043.
- Cluster health: 041.
