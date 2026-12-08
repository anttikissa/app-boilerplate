-- files: the message's attachments as an ASON list of { file, name, size, w?, h? }; the bytes are in
-- config.files/<file>. NULL means none.
ALTER TABLE messages ADD COLUMN files TEXT;
