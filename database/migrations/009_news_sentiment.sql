CREATE TABLE IF NOT EXISTS news_sentiment (
 article_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 content_hash CHAR(64) NOT NULL,
 label ENUM('positive','negative','neutral') NOT NULL,
 scores JSON NOT NULL,
 model VARCHAR(128) NOT NULL,
 analyzed_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(article_id) REFERENCES news_articles(id) ON DELETE CASCADE
) ENGINE=InnoDB;
