CREATE TABLE IF NOT EXISTS paper_account_resets (
 archived_account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
 reset_at_ms BIGINT UNSIGNED NOT NULL,
 previous_initial_cash BIGINT UNSIGNED NOT NULL,
 final_cash BIGINT UNSIGNED NOT NULL,
 fills INT UNSIGNED NOT NULL,
 open_positions INT UNSIGNED NOT NULL,
 open_pending INT UNSIGNED NOT NULL,
 new_initial_cash BIGINT UNSIGNED NOT NULL,
 KEY (reset_at_ms),
 FOREIGN KEY (archived_account_id) REFERENCES paper_accounts(id)
) ENGINE=InnoDB;
