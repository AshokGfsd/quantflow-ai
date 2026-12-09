CREATE TABLE IF NOT EXISTS paper_auto_config (
 id TINYINT UNSIGNED PRIMARY KEY,
 generation CHAR(36) NOT NULL,
 strategy_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version INT UNSIGNED NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 armed_at_ms BIGINT UNSIGNED NOT NULL,
 FOREIGN KEY(strategy_id,version) REFERENCES strategy_revisions(strategy_id,version),
 CHECK(id=1)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS paper_auto_decisions (
 id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 strategy_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version INT UNSIGNED NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 candle_timestamp_ms BIGINT UNSIGNED NOT NULL,
 decision ENUM('BUY','EXIT','HOLD','SKIP','REJECT') NOT NULL,
 state ENUM('RECORDED','FILLED','BLOCKED_OR_UNCONFIRMED') NOT NULL,
 report JSON NOT NULL,
 created_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY (strategy_id,version,instrument,candle_timestamp_ms),
 FOREIGN KEY(strategy_id,version) REFERENCES strategy_revisions(strategy_id,version)
) ENGINE=InnoDB;
