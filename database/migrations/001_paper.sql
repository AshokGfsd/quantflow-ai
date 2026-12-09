CREATE TABLE IF NOT EXISTS paper_accounts (
 id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 initial_cash BIGINT UNSIGNED NOT NULL,
 cash BIGINT UNSIGNED NOT NULL,
 max_order_value BIGINT UNSIGNED NOT NULL,
 max_position_quantity BIGINT UNSIGNED NOT NULL,
 max_quote_age_ms INT UNSIGNED NOT NULL,
 halted BOOLEAN NOT NULL DEFAULT FALSE,
 CHECK (max_order_value > 0 AND max_position_quantity > 0 AND max_quote_age_ms > 0)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS paper_positions (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 quantity BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY (account_id,instrument),
 FOREIGN KEY (account_id) REFERENCES paper_accounts(id),
 CHECK (quantity > 0)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS paper_fills (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 side ENUM('BUY','SELL') NOT NULL,
 quantity BIGINT UNSIGNED NOT NULL,
 price BIGINT UNSIGNED NOT NULL,
 cash_after BIGINT UNSIGNED NOT NULL,
 position_after BIGINT UNSIGNED NOT NULL,
 quote_timestamp_ms BIGINT UNSIGNED NOT NULL,
 executed_at_ms BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY (account_id,order_id),
 FOREIGN KEY (account_id) REFERENCES paper_accounts(id),
 CHECK (quantity > 0 AND price > 0)
) ENGINE=InnoDB;
