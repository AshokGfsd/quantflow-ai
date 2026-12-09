CREATE TABLE IF NOT EXISTS broker_connections (
 provider ENUM('upstox','zerodha') PRIMARY KEY,
 config_id CHAR(36) NOT NULL,
 encrypted_config VARBINARY(4096) NOT NULL,
 encrypted_token VARBINARY(8192) NULL,
 token_expiry_ms BIGINT UNSIGNED NULL,
 flow_hash CHAR(64) NULL,
 updated_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS broker_oauth (
 provider ENUM('upstox','zerodha') PRIMARY KEY,
 state_hash CHAR(64) NOT NULL UNIQUE,
 session_hash CHAR(64) NOT NULL,
 expires_ms BIGINT UNSIGNED NOT NULL,
 FOREIGN KEY(provider) REFERENCES broker_connections(provider)
) ENGINE=InnoDB;
