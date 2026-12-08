-- Full-text search over message text. The index reads the text from messages (external content) and
-- holds only live user messages: no system messages, deleted messages or empty file-only messages. Accents
-- fold away, so "hyvia" finds "hyviä". The triggers keep it in step, imports included.
CREATE VIRTUAL TABLE message_search USING fts5(
	text, content = 'messages', content_rowid = 'rowid', tokenize = 'unicode61 remove_diacritics 2'
);

INSERT INTO message_search (rowid, text)
SELECT rowid, text FROM messages WHERE kind IS NULL AND deleted_at IS NULL AND text != '';

CREATE TRIGGER message_search_insert AFTER INSERT ON messages
WHEN NEW.kind IS NULL AND NEW.deleted_at IS NULL AND NEW.text != '' BEGIN
	INSERT INTO message_search (rowid, text) VALUES (NEW.rowid, NEW.text);
END;

CREATE TRIGGER message_search_update AFTER UPDATE OF text, kind, deleted_at ON messages BEGIN
	INSERT INTO message_search (message_search, rowid, text) SELECT 'delete', OLD.rowid, OLD.text
	WHERE OLD.kind IS NULL AND OLD.deleted_at IS NULL AND OLD.text != '';
	INSERT INTO message_search (rowid, text) SELECT NEW.rowid, NEW.text
	WHERE NEW.kind IS NULL AND NEW.deleted_at IS NULL AND NEW.text != '';
END;

CREATE TRIGGER message_search_delete AFTER DELETE ON messages
WHEN OLD.kind IS NULL AND OLD.deleted_at IS NULL AND OLD.text != '' BEGIN
	INSERT INTO message_search (message_search, rowid, text) VALUES ('delete', OLD.rowid, OLD.text);
END;
