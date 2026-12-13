-- Marks the message change that adds a message, so clients count it as unread once, never on its later changes.
ALTER TABLE changes ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
