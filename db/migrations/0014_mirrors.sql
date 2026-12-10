-- Mirrors of other chat services (plugins): read-only channels, and which local user, channel or message
-- stands for each outside one. meta holds what the plugin needs to notice a change, such as a photo URL.
ALTER TABLE channels ADD COLUMN read_only INTEGER NOT NULL DEFAULT 0;

CREATE TABLE mirror_ids (
	source TEXT NOT NULL,
	external_id TEXT NOT NULL,
	local_id TEXT NOT NULL,
	meta TEXT,
	PRIMARY KEY (source, external_id)
);
CREATE INDEX mirror_ids_local ON mirror_ids (local_id);
