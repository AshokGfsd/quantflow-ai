CREATE TABLE IF NOT EXISTS paper_fill_sequence (
 seq BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 UNIQUE KEY (account_id,order_id),
 FOREIGN KEY(account_id,order_id) REFERENCES paper_fills(account_id,order_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS paper_daily_loss_limits (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 max_realized_loss BIGINT UNSIGNED NOT NULL,
 FOREIGN KEY(account_id) REFERENCES paper_accounts(id),
 CHECK(max_realized_loss>0)
) ENGINE=InnoDB;
