-- Custom emoji images stored in config.files (synced from a mirror plugin; future uploads fit here too).
-- name is the lowercase shortcode without colons (e.g. "torille"); source_url tracks the upstream image URL
-- so aliases share one file and unchanged images are not downloaded again.
CREATE TABLE custom_emoji (
	name TEXT PRIMARY KEY COLLATE NOCASE,
	file TEXT NOT NULL,
	source_url TEXT
);
CREATE INDEX custom_emoji_source_url ON custom_emoji (source_url);
