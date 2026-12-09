CREATE TABLE IF NOT EXISTS backtest_quota (
 id TINYINT UNSIGNED PRIMARY KEY CHECK(id=1)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS backtest_runs (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 strategy_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 version INT UNSIGNED NULL,
 config JSON NOT NULL,
 candles JSON NOT NULL,
 result JSON NOT NULL,
 dataset_hash CHAR(64) NOT NULL,
 config_hash CHAR(64) NOT NULL,
 created_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(strategy_id,version) REFERENCES strategy_revisions(strategy_id,version)
) ENGINE=InnoDB;
