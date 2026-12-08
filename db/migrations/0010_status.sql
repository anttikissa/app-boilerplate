-- A short status beside each user's name, such as "📍 At booth B12", with an optional emoji and end time.
ALTER TABLE users ADD COLUMN status_text TEXT;
ALTER TABLE users ADD COLUMN status_emoji TEXT;
ALTER TABLE users ADD COLUMN status_expires_at INTEGER;
