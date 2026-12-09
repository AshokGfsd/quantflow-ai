CREATE TABLE IF NOT EXISTS paper_portfolio_limits (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 max_instrument_cost BIGINT UNSIGNED NULL,
 max_open_loss BIGINT UNSIGNED NULL,
 FOREIGN KEY(account_id) REFERENCES paper_accounts(id),
 CHECK(max_instrument_cost IS NULL OR max_instrument_cost>0),
 CHECK(max_open_loss IS NULL OR max_open_loss>0)
) ENGINE=InnoDB;
