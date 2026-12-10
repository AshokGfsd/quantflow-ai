CREATE TABLE IF NOT EXISTS paper_auto_assignments (
 config_id TINYINT UNSIGNED NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 strategy_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version INT UNSIGNED NOT NULL,
 PRIMARY KEY(config_id,instrument),
 FOREIGN KEY(config_id,instrument) REFERENCES paper_auto_instruments(config_id,instrument) ON DELETE CASCADE,
 FOREIGN KEY(strategy_id,version) REFERENCES strategy_revisions(strategy_id,version)
) ENGINE=InnoDB;
