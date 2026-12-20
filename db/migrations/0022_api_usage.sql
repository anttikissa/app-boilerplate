-- Count external requests, including retries, without copying private data into the usage history.
CREATE TABLE api_usage (
 id INTEGER PRIMARY KEY,
 started_at INTEGER NOT NULL,
 provider TEXT NOT NULL,
 operation TEXT NOT NULL,
 status INTEGER,
 network_error TEXT,
 rate_limits TEXT,
 units REAL,
 unit_price REAL,
 currency TEXT
);
