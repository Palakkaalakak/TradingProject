-- One-time account reset for the new localhost sync generation.
DELETE FROM admin_signins;
DELETE FROM sessions;
DELETE FROM auth_budget;
DELETE FROM github_connection;
DELETE FROM snapshot_chunks;
DELETE FROM chain_snapshots;
DELETE FROM plans;
DELETE FROM audit;
DELETE FROM exits;
DELETE FROM trades;
DELETE FROM collections;
DELETE FROM account_events;
DELETE FROM installation;
DELETE FROM accounts;
UPDATE workspace_sync SET saved_revision=NULL, repository=NULL, remote_sha=NULL WHERE id=1;

ALTER TABLE installation ADD COLUMN second_digest TEXT NOT NULL DEFAULT '';
ALTER TABLE installation ADD COLUMN second_salt TEXT NOT NULL DEFAULT '';
CREATE TABLE admin_challenges (
  hash TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
