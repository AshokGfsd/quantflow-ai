CREATE TABLE IF NOT EXISTS paper_auto_protection (
 config_id TINYINT UNSIGNED NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 stop_loss_bps SMALLINT UNSIGNED NULL,
 target_profit_bps SMALLINT UNSIGNED NULL,
 trailing_stop_bps SMALLINT UNSIGNED NULL,
 cooldown_bars SMALLINT UNSIGNED NOT NULL DEFAULT 0,
 entry_price BIGINT UNSIGNED NULL,
 entry_executed_ms BIGINT UNSIGNED NULL,
 peak_close BIGINT UNSIGNED NULL,
 last_exit_candle_ms BIGINT UNSIGNED NULL,
 PRIMARY KEY(config_id,instrument),
 FOREIGN KEY(config_id,instrument) REFERENCES paper_auto_instruments(config_id,instrument) ON DELETE CASCADE,
 CHECK(stop_loss_bps IS NULL OR stop_loss_bps BETWEEN 1 AND 9999),
 CHECK(target_profit_bps IS NULL OR target_profit_bps BETWEEN 1 AND 10000),
 CHECK(trailing_stop_bps IS NULL OR trailing_stop_bps BETWEEN 1 AND 9999),
 CHECK(cooldown_bars<=500)
) ENGINE=InnoDB;
