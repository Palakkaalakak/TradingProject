-- Operator-only, one-time reset against the chosen workspace with its server stopped.
-- Do not add this file to automatic migrations. Accounts and trading records stay intact.
UPDATE installation SET setup_pending=1 WHERE id=1;
UPDATE accounts SET digest='', salt='';
DELETE FROM sessions;
DELETE FROM auth_budget;
