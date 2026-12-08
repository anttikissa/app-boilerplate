-- Show a display name beside each nick, and system messages such as "joined" in channel timelines.
ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE messages ADD COLUMN kind TEXT;
