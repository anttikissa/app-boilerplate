-- Per-user read positions for channels (on members) and watched threads (thread_reads).
-- Existing members and thread participants start caught up to the latest message so deploying creates no phantom unreads.
ALTER TABLE members ADD COLUMN last_read_id TEXT NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN marked_unread INTEGER NOT NULL DEFAULT 0;

UPDATE members
SET last_read_id = coalesce(
	(SELECT max(m.id) FROM messages m
	 WHERE m.channel_id = members.channel_id
	   AND (m.thread_id IS NULL OR m.also_send = 1)
	   AND m.kind IS NULL
	   AND m.deleted_at IS NULL),
	''
);

CREATE TABLE thread_reads (
	thread_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	last_read_id TEXT NOT NULL DEFAULT '',
	marked_unread INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (thread_id, user_id)
);
CREATE INDEX thread_reads_user ON thread_reads (user_id, thread_id);

-- Seed watched threads for existing root authors and repliers at each thread's latest reply.
INSERT OR IGNORE INTO thread_reads (thread_id, user_id, last_read_id, marked_unread)
SELECT DISTINCT root.id, p.user_id, coalesce(latest.max_id, ''), 0
FROM messages root
JOIN (
	SELECT thread_id AS tid, max(id) AS max_id
	FROM messages
	WHERE thread_id IS NOT NULL AND kind IS NULL AND deleted_at IS NULL
	GROUP BY thread_id
) latest ON latest.tid = root.id
JOIN (
	SELECT id AS tid, user_id FROM messages WHERE thread_id IS NULL
	UNION
	SELECT thread_id AS tid, user_id FROM messages WHERE thread_id IS NOT NULL AND deleted_at IS NULL
) p ON p.tid = root.id
JOIN members mem ON mem.channel_id = root.channel_id AND mem.user_id = p.user_id;
