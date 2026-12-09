CREATE TABLE IF NOT EXISTS paper_risk_limits (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 max_daily_orders INT UNSIGNED NOT NULL,
 max_open_positions INT UNSIGNED NOT NULL,
 max_gross_cost BIGINT UNSIGNED NOT NULL,
 max_daily_buy_value BIGINT UNSIGNED NOT NULL,
 FOREIGN KEY(account_id) REFERENCES paper_accounts(id),
 CHECK(max_daily_orders>0 AND max_open_positions>0 AND max_gross_cost>0 AND max_daily_buy_value>0)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS research_scans (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 strategy_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version INT UNSIGNED NOT NULL,
 report JSON NOT NULL,
 created_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(strategy_id,version) REFERENCES strategy_revisions(strategy_id,version)
) ENGINE=InnoDB;
