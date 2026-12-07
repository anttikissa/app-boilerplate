-- Support message edits, soft-deleted message tombstones, and frozen reply excerpts.
ALTER TABLE messages ADD COLUMN edited_at INTEGER;
ALTER TABLE messages ADD COLUMN deleted_at INTEGER;
ALTER TABLE messages ADD COLUMN reply_excerpt TEXT;
