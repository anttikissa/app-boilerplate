-- Who each message mentions as @username, for highlights and mention pushes.
CREATE TABLE mentions (
	message_id TEXT NOT NULL REFERENCES messages (id),
	user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	PRIMARY KEY (message_id, user_id)
);
