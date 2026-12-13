-- Usernames compare without case in any script; SQLite's NOCASE folds only A to Z. username_key holds the
-- lowercase username (JavaScript toLowerCase) for uniqueness and lookups.
ALTER TABLE users ADD COLUMN username_key TEXT;
UPDATE users SET username_key = lower(username);
CREATE UNIQUE INDEX users_username_key ON users (username_key);
