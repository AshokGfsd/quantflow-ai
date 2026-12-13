CREATE TABLE IF NOT EXISTS instruments (
 instrument VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
 exchange VARCHAR(8) NOT NULL,
 segment VARCHAR(16) NOT NULL,
 symbol VARCHAR(100) NOT NULL,
 name VARCHAR(200) NOT NULL,
 source VARCHAR(32) NOT NULL,
 first_seen_ms BIGINT UNSIGNED NOT NULL,
 last_seen_ms BIGINT UNSIGNED NOT NULL,
 KEY (symbol),
 KEY (name)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS core_ml_model_registry (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 model_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 model_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 model_text MEDIUMTEXT NOT NULL,
 metadata JSON NOT NULL,
 status ENUM('ACTIVE','REPLACED','REMOVED') NOT NULL,
 installed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 changed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE KEY (model_sha256)
) ENGINE=InnoDB;
INSERT IGNORE INTO core_ml_model_registry (model_id, model_sha256, model_text, metadata, status, installed_at)
 SELECT model_id, model_sha256, model_text, metadata, 'ACTIVE', installed_at FROM core_ml_models WHERE id=1;
