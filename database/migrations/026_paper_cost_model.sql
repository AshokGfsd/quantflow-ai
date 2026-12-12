CREATE TABLE IF NOT EXISTS paper_cost_models (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 model JSON NOT NULL,
 FOREIGN KEY(account_id) REFERENCES paper_accounts(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS paper_fill_charges (
 account_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 charges JSON NOT NULL,
 PRIMARY KEY(account_id,order_id),
 FOREIGN KEY(account_id,order_id) REFERENCES paper_fills(account_id,order_id)
) ENGINE=InnoDB;
