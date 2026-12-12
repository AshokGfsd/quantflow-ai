CREATE TABLE IF NOT EXISTS paper_entry_controls (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 max_risk_per_trade BIGINT UNSIGNED NULL,
 max_orders_per_minute SMALLINT UNSIGNED NULL,
 max_price_deviation_bps SMALLINT UNSIGNED NULL,
 max_consecutive_losses SMALLINT UNSIGNED NULL,
 FOREIGN KEY(account_id) REFERENCES paper_accounts(id),
 CHECK(max_risk_per_trade IS NULL OR max_risk_per_trade>0),
 CHECK(max_orders_per_minute IS NULL OR max_orders_per_minute BETWEEN 1 AND 600),
 CHECK(max_price_deviation_bps IS NULL OR max_price_deviation_bps BETWEEN 1 AND 5000),
 CHECK(max_consecutive_losses IS NULL OR max_consecutive_losses BETWEEN 1 AND 100)
) ENGINE=InnoDB;
