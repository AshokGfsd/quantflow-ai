CREATE TABLE IF NOT EXISTS broker_analytics_tokens (
 provider ENUM('upstox') PRIMARY KEY,
 token_id CHAR(36) NOT NULL,
 encrypted_token VARBINARY(8192) NOT NULL,
 expires_ms BIGINT UNSIGNED NOT NULL,
 added_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 last_error VARCHAR(160) NULL
) ENGINE=InnoDB;
