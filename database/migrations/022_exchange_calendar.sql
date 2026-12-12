CREATE TABLE IF NOT EXISTS exchange_calendar_days (
 exchange ENUM('NSE_EQ') NOT NULL,
 source ENUM('UPSTOX') NOT NULL,
 calendar_day DATE NOT NULL,
 kind ENUM('HOLIDAY','SPECIAL_SESSION') NOT NULL,
 description VARCHAR(160) NOT NULL,
 PRIMARY KEY(exchange,source,calendar_day)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS exchange_calendar_syncs (
 exchange ENUM('NSE_EQ') NOT NULL,
 source ENUM('UPSTOX') NOT NULL,
 calendar_year SMALLINT UNSIGNED NOT NULL,
 day_count SMALLINT UNSIGNED NOT NULL,
 retrieved_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(exchange,source,calendar_year)
) ENGINE=InnoDB;
