-- private: only the channel's members see it, its messages and its files; members add others.
ALTER TABLE channels ADD COLUMN private INTEGER NOT NULL DEFAULT 0;

-- uploads: who uploaded each file in config.files and the channel it was first sent in (NULL until then).
-- A file in a private channel opens only for its members, an unsent one only for its uploader.
CREATE TABLE uploads (
	file TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	channel_id TEXT,
	created_at INTEGER NOT NULL
);
