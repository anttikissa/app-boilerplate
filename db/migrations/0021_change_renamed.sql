-- Marks the user change that renames the user, so clients reload pins, search and Activity without guessing.
ALTER TABLE changes ADD COLUMN renamed INTEGER NOT NULL DEFAULT 0;
