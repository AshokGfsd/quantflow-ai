ALTER TABLE paper_auto_decisions
 ADD COLUMN model_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD COLUMN probability DOUBLE NULL,
 ADD COLUMN risk_result ENUM('PASSED','BLOCKED','UNCONFIRMED','NOT_EVALUATED') NULL,
 ADD COLUMN processing_ms INT UNSIGNED NULL,
 ADD CONSTRAINT paper_auto_decisions_probability CHECK (probability IS NULL OR (probability >= 0 AND probability <= 1));
