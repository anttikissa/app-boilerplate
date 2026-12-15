-- Accounts have no profile or password. A device or agent has its own revocable session.
CREATE TABLE users (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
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

CREATE TABLE device_codes (
 code TEXT PRIMARY KEY,
 issuer TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
