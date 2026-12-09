CREATE TABLE IF NOT EXISTS paper_pending_orders (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 side ENUM('BUY','SELL') NOT NULL,
 order_type ENUM('LIMIT','STOP_MARKET') NOT NULL,
 quantity BIGINT UNSIGNED NOT NULL,
 filled_quantity BIGINT UNSIGNED NOT NULL DEFAULT 0,
 max_slice BIGINT UNSIGNED NOT NULL,
 threshold_price BIGINT UNSIGNED NOT NULL,
 fee_bps SMALLINT UNSIGNED NOT NULL,
 slippage_bps SMALLINT UNSIGNED NOT NULL,
 ttl_minutes SMALLINT UNSIGNED NOT NULL,
 state ENUM('OPEN','TRIGGERED','PARTIALLY_FILLED','FILLED','CANCELLED','EXPIRED') NOT NULL DEFAULT 'OPEN',
 created_ms BIGINT UNSIGNED NOT NULL,
 expires_ms BIGINT UNSIGNED NOT NULL,
 last_observed_ms BIGINT UNSIGNED NULL,
 fill_count INT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(account_id,id),
 KEY pending_state(account_id,state),
 FOREIGN KEY(account_id) REFERENCES paper_accounts(id),
 CHECK(quantity>0 AND filled_quantity<=quantity AND max_slice>0 AND max_slice<=quantity AND threshold_price>0 AND fee_bps<=1000 AND slippage_bps<=1000 AND ttl_minutes BETWEEN 1 AND 480)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS paper_pending_fills (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 pending_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 PRIMARY KEY(account_id,order_id),
 FOREIGN KEY(account_id,order_id) REFERENCES paper_fills(account_id,order_id),
 FOREIGN KEY(account_id,pending_id) REFERENCES paper_pending_orders(account_id,id)
) ENGINE=InnoDB;
