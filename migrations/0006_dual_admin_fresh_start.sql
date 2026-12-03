-- One-time fresh start requested for this release. Migration history prevents repeat wipes.
DELETE FROM sessions;
DELETE FROM auth_budget;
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

ALTER TABLE installation DROP COLUMN setup_pending;
ALTER TABLE installation ADD COLUMN first_digest TEXT NOT NULL;
ALTER TABLE installation ADD COLUMN first_salt TEXT NOT NULL;
ALTER TABLE installation ADD COLUMN second_digest TEXT NOT NULL;
ALTER TABLE installation ADD COLUMN second_salt TEXT NOT NULL;
CREATE TABLE admin_challenges (
  hash TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE admin_signins (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, workspace TEXT NOT NULL, recorded TEXT NOT NULL
);
