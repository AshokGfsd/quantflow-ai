CREATE TABLE IF NOT EXISTS archive_sync_preferences (
 id TINYINT UNSIGNED PRIMARY KEY,
 config JSON NOT NULL,
 generation CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 CHECK(id=1)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS archive_sync_runs (
 run_day DATE NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 provider ENUM('upstox','zerodha') NOT NULL,
 bar_interval ENUM('1m','5m','1d') NOT NULL,
 state ENUM('STARTED','COMPLETE','NO_DATA','PARTIAL','FAILED') NOT NULL,
 confirmed_rows INT UNSIGNED NOT NULL DEFAULT 0,
 started_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
 finished_at TIMESTAMP(3) NULL,
 PRIMARY KEY(run_day,provider,instrument,bar_interval)
) ENGINE=InnoDB;
