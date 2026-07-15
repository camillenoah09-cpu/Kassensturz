-- 001_init: core tables for phase 1 (accounts, categories, transactions, rules).
-- goals / goal_allocations / positions are later phases and intentionally absent.

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('giro', 'depot', 'cash')),
  iban TEXT
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  parent_id INTEGER REFERENCES categories(id),
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'transfer'))
);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  booking_date TEXT NOT NULL,
  value_date TEXT,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  counterparty TEXT,
  purpose TEXT,
  category_id INTEGER REFERENCES categories(id),
  import_hash TEXT NOT NULL,
  source_file TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Dedup is scoped per account: the same booking on a second account is a
-- distinct transaction, not a duplicate (decision 2026-07-15, spec in docs/schema.md).
CREATE UNIQUE INDEX idx_transactions_account_import_hash ON transactions(account_id, import_hash);
CREATE INDEX idx_transactions_booking_date ON transactions(booking_date);
CREATE INDEX idx_transactions_category_id ON transactions(category_id);

CREATE TABLE rules (
  id INTEGER PRIMARY KEY,
  priority INTEGER NOT NULL DEFAULT 0,
  field TEXT NOT NULL CHECK (field IN ('counterparty', 'purpose', 'both')),
  pattern TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  active INTEGER NOT NULL DEFAULT 1
);
