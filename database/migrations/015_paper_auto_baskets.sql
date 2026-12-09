CREATE TABLE IF NOT EXISTS paper_auto_instruments (
 config_id TINYINT UNSIGNED NOT NULL,
 instrument VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 ordinal SMALLINT UNSIGNED NOT NULL,
 PRIMARY KEY(config_id,instrument),
 UNIQUE KEY(config_id,ordinal),
 FOREIGN KEY(config_id) REFERENCES paper_auto_config(id),
 CHECK(ordinal<5)
) ENGINE=InnoDB;
