-- Keep only the current value. The version protects concurrent edits.
CREATE TABLE note (
 id INTEGER PRIMARY KEY CHECK(id=1),
 text TEXT NOT NULL,
 seq INTEGER NOT NULL,
 edited INTEGER NOT NULL,
 edit TEXT NOT NULL
);
INSERT INTO note VALUES(1,'',0,0,'');
