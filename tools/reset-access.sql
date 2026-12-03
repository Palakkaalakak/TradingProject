-- Destructive local factory reset. Use only with the server stopped.
DELETE FROM admin_challenges;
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
