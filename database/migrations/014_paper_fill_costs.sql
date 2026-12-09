CREATE TABLE IF NOT EXISTS paper_fill_costs (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 fee_bps SMALLINT UNSIGNED NOT NULL,
 fee_paise BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(account_id,order_id),
 FOREIGN KEY(account_id,order_id) REFERENCES paper_fills(account_id,order_id),
 CHECK(fee_bps<=1000)
) ENGINE=InnoDB;
