-- Channel ownership and replies-only mode: when replies_only is 1, only the owner can post new
-- top-level messages, rename the channel, pin messages, or change channel settings; everyone else
-- can react and reply in threads.
ALTER TABLE channels ADD COLUMN owner_id TEXT REFERENCES users (id);
ALTER TABLE channels ADD COLUMN replies_only INTEGER NOT NULL DEFAULT 0;
