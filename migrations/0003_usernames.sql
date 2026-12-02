ALTER TABLE accounts RENAME COLUMN email TO username;
ALTER TABLE accounts ADD COLUMN legacy_login TEXT;
-- Keep old credentials usable without exposing old addresses as workspace names.
UPDATE accounts SET legacy_login=username, username='legacy-' || rowid;
CREATE UNIQUE INDEX accounts_legacy_login ON accounts(legacy_login) WHERE legacy_login IS NOT NULL;
