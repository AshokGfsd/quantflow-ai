CREATE TABLE IF NOT EXISTS broker_token_automation (
 provider ENUM('upstox','zerodha') PRIMARY KEY,
 secret_id CHAR(36) NOT NULL,
 encrypted_secret VARBINARY(512) NOT NULL,
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 request_time CHAR(5) NOT NULL DEFAULT '08:30',
 user_id VARCHAR(64) NULL,
 requested_at_ms BIGINT UNSIGNED NULL,
 request_expires_ms BIGINT UNSIGNED NULL,
 requested_day CHAR(10) NULL,
 last_result VARCHAR(200) NULL,
 updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 FOREIGN KEY(provider) REFERENCES broker_connections(provider)
) ENGINE=InnoDB;
