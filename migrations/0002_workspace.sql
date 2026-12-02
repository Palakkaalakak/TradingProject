ALTER TABLE accounts ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN workspace TEXT REFERENCES accounts(id);
CREATE TABLE installation (
  id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL REFERENCES accounts(id),
  second_digest TEXT NOT NULL, second_salt TEXT NOT NULL, registration INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE admin_challenges (
  hash TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL
);
CREATE TABLE account_events (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL REFERENCES accounts(id), workspace TEXT REFERENCES accounts(id),
  action TEXT NOT NULL, recorded TEXT NOT NULL
);
CREATE TABLE collections (
  id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL CHECK(kind IN ('portfolio','watchlist')), name TEXT NOT NULL COLLATE NOCASE,
  symbols TEXT NOT NULL DEFAULT '[]', UNIQUE(account,kind,name)
);
ALTER TABLE trades ADD COLUMN portfolio TEXT REFERENCES collections(id);
CREATE TABLE chain_snapshots (
  id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), symbol TEXT NOT NULL,
  expiry TEXT NOT NULL, source TEXT NOT NULL, bucket TEXT NOT NULL, as_of TEXT NOT NULL,
  captured TEXT NOT NULL, spot REAL NOT NULL, details TEXT NOT NULL,
  UNIQUE(account,symbol,expiry,source,bucket)
);
CREATE INDEX snapshot_lookup ON chain_snapshots(account,symbol,captured DESC,id);
CREATE TABLE snapshot_chunks (
  snapshot TEXT NOT NULL REFERENCES chain_snapshots(id) ON DELETE CASCADE,
  part INTEGER NOT NULL, rows TEXT NOT NULL, PRIMARY KEY(snapshot,part)
);
