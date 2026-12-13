CREATE TABLE IF NOT EXISTS ai_conversations (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
 title VARCHAR(80) NOT NULL,
 created_at_ms BIGINT UNSIGNED NOT NULL,
 updated_at_ms BIGINT UNSIGNED NOT NULL,
 KEY (updated_at_ms)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ai_conversation_turns (
 conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 seq SMALLINT UNSIGNED NOT NULL,
 question TEXT NOT NULL,
 answer JSON NOT NULL,
 created_at_ms BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY (conversation_id, seq),
 FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id)
) ENGINE=InnoDB;
