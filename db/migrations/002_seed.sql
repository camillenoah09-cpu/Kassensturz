-- 002_seed: default categories and default account.
-- Idempotent: categories via UNIQUE(name) + OR IGNORE, account via NOT EXISTS guard.
-- No seed rules — Noah creates rules via the UI.

INSERT OR IGNORE INTO categories (name, kind) VALUES
  ('Miete/Wohnen', 'expense'),
  ('Lebensmittel', 'expense'),
  ('Mobilität', 'expense'),
  ('Abos', 'expense'),
  ('Freizeit', 'expense'),
  ('Sonstiges', 'expense'),
  ('Gehalt/Minijob', 'income'),
  ('Nachhilfe', 'income'),
  ('Sparen/Depot', 'transfer');

INSERT INTO accounts (name, type)
SELECT 'Girokonto', 'giro'
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE name = 'Girokonto');
