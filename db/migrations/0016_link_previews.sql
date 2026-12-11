-- Link previews under a message (ASON list of Preview), such as the cards a mirror plugin copies from Slack.
ALTER TABLE messages ADD COLUMN previews TEXT;
