-- A profile photo for each user: the name of a saved file in config.files, shown beside their messages.
ALTER TABLE users ADD COLUMN photo TEXT;
