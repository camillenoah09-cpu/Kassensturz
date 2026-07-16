-- 003_account_type_credit: allow account type 'credit' (phase 2b — credit card
-- as its own account, see docs/decisions.md 2026-07-16).
--
-- SQLite cannot alter a CHECK constraint, so this is the 12-step table rebuild
-- from https://www.sqlite.org/lang_altertable.html#otherwise: new table with the
-- extended CHECK, copy rows (ids preserved -> transactions.account_id stays
-- valid), drop old, rename new. accounts has no indexes, triggers or views, so
-- there is nothing to recreate after the rename.
--
-- runner:foreign_keys=off
-- The marker line above tells the migration runner (server/src/db.ts) to turn
-- PRAGMA foreign_keys OFF before this migration's transaction (the pragma is a
-- silent no-op inside one) and to run PRAGMA foreign_key_check BEFORE the
-- commit; any violation throws and rolls the whole rebuild back. FKs are
-- re-enabled afterwards either way.

CREATE TABLE accounts_new (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('giro', 'depot', 'cash', 'credit')),
  iban TEXT
);

INSERT INTO accounts_new (id, name, type, iban)
SELECT id, name, type, iban FROM accounts;

DROP TABLE accounts;

ALTER TABLE accounts_new RENAME TO accounts;
