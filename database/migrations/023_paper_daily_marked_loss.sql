CREATE TABLE IF NOT EXISTS paper_daily_marked_loss_limits (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 max_marked_loss BIGINT UNSIGNED NOT NULL,
 FOREIGN KEY(account_id) REFERENCES paper_accounts(id),
 CHECK(max_marked_loss>0)
) ENGINE=InnoDB;
