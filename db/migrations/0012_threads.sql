-- Slack-compatible threads: one level deep, optional broadcast to the channel timeline.
-- Existing inline quote-replies convert into thread replies under their root message.
ALTER TABLE messages ADD COLUMN thread_id TEXT REFERENCES messages (id);
ALTER TABLE messages ADD COLUMN also_send INTEGER NOT NULL DEFAULT 0;

WITH RECURSIVE chain(id, root_id, depth) AS (
	SELECT id, reply_to, 1 FROM messages WHERE reply_to IS NOT NULL
	UNION ALL
	SELECT c.id, m.reply_to, c.depth + 1
	FROM chain c
	JOIN messages m ON m.id = c.root_id
	WHERE m.reply_to IS NOT NULL AND c.depth < 32
),
resolved AS (
	SELECT c.id, c.root_id
	FROM chain c
	JOIN messages m ON m.id = c.root_id
	WHERE m.reply_to IS NULL
)
UPDATE messages
SET thread_id = (SELECT root_id FROM resolved WHERE resolved.id = messages.id)
WHERE reply_to IS NOT NULL
  AND EXISTS (SELECT 1 FROM resolved WHERE resolved.id = messages.id);

CREATE INDEX messages_thread ON messages (thread_id, id) WHERE thread_id IS NOT NULL;
CREATE INDEX messages_channel_timeline ON messages (channel_id, id) WHERE thread_id IS NULL OR also_send = 1;
