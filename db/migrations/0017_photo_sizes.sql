-- Each profile photo has two files: photo, a small one for avatars beside names, and photo_large for the
-- profile page and zoom. The server fills photo_large for older photos at startup (see sizeOldPhotos).
ALTER TABLE users ADD COLUMN photo_large TEXT;
