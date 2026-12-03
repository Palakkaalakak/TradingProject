-- The owner's account password now grants admin access. Retire all old sessions.
DELETE FROM sessions;
DROP TABLE admin_challenges;
ALTER TABLE installation DROP COLUMN second_digest;
ALTER TABLE installation DROP COLUMN second_salt;
ALTER TABLE installation ADD COLUMN setup_pending INTEGER NOT NULL DEFAULT 0 CHECK(setup_pending IN (0,1));
