-- Keep the existing first admin password, accounts, trades, and backup revision.
DROP TABLE admin_challenges;
ALTER TABLE installation DROP COLUMN second_digest;
ALTER TABLE installation DROP COLUMN second_salt;
