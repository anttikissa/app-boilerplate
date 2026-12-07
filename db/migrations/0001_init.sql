-- Accounts, device and agent sessions, channels, messages, reactions and the change log.
CREATE TABLE users (
	id TEXT PRIMARY KEY,
	username TEXT NOT NULL UNIQUE COLLATE NOCASE,
	password_hash TEXT NOT NULL,
	created_at INTEGER NOT NULL
);

-- One row per logged-in device or agent token. Only the token's hash is stored.
CREATE TABLE sessions (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	token_hash TEXT NOT NULL UNIQUE,
	kind TEXT NOT NULL CHECK (kind IN ('device', 'agent')),
	label TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	last_used_at INTEGER NOT NULL,
	read_only INTEGER NOT NULL DEFAULT 0,
	expires_at INTEGER,
	push_endpoint TEXT UNIQUE,
	push_p256dh TEXT,
	push_auth TEXT,
	apns_token TEXT UNIQUE,
	apns_sandbox INTEGER
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE pairing_codes (
	code TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	read_only INTEGER NOT NULL,
	token_days INTEGER,
	expires_at INTEGER NOT NULL
);

CREATE TABLE channels (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL UNIQUE COLLATE NOCASE,
	created_at INTEGER NOT NULL
);

CREATE TABLE members (
	channel_id TEXT NOT NULL REFERENCES channels (id),
	user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	joined_at INTEGER NOT NULL,
	PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX members_user ON members (user_id);

CREATE TABLE messages (
	id TEXT PRIMARY KEY,
	channel_id TEXT NOT NULL REFERENCES channels (id),
	user_id TEXT NOT NULL REFERENCES users (id),
	text TEXT NOT NULL,
	reply_to TEXT REFERENCES messages (id),
	nonce TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	UNIQUE (user_id, nonce)
);
CREATE INDEX messages_channel ON messages (channel_id, id);

CREATE TABLE reactions (
	message_id TEXT NOT NULL REFERENCES messages (id),
	user_id TEXT NOT NULL REFERENCES users (id),
	emoji TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (message_id, emoji, user_id)
);

-- Every write adds a row. type: channel (item_id is the channel), member (user_id joined or left
-- channel_id), message (item_id is the message in channel_id).
CREATE TABLE changes (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	type TEXT NOT NULL,
	item_id TEXT NOT NULL,
	channel_id TEXT,
	user_id TEXT
);
