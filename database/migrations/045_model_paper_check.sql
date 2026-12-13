ALTER TABLE core_ml_model_registry MODIFY status ENUM('ACTIVE','REPLACED','REMOVED','PAPER_CHECK','REJECTED') NOT NULL, ADD COLUMN ever_active BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE core_ml_model_registry SET ever_active=TRUE WHERE status IN ('ACTIVE','REPLACED','REMOVED');
CREATE TABLE IF NOT EXISTS core_ml_paper_predictions (
 registry_id INT UNSIGNED NOT NULL,
 candle_ms BIGINT UNSIGNED NOT NULL,
 probability DOUBLE NOT NULL,
 ist_date DATE NOT NULL,
 realized DOUBLE NULL,
 created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 resolved_at TIMESTAMP(3) NULL,
 PRIMARY KEY (registry_id, candle_ms),
 CONSTRAINT paper_prediction_model FOREIGN KEY (registry_id) REFERENCES core_ml_model_registry(id) ON DELETE CASCADE
) ENGINE=InnoDB;
