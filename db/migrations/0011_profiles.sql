-- User profile details: title, IANA time zone, and arbitrary label/value fields (stored as ASON) for Slack bridges.
ALTER TABLE users ADD COLUMN title TEXT;
ALTER TABLE users ADD COLUMN timezone TEXT;
ALTER TABLE users ADD COLUMN profile_fields TEXT NOT NULL DEFAULT '[]';
