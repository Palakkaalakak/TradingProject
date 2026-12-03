-- Machine-local settings. Do not include this table in workspace backups.
CREATE TABLE github_connection (
  id INTEGER PRIMARY KEY CHECK(id=1),
  repository TEXT NOT NULL,
  token_ciphertext TEXT NOT NULL
);
