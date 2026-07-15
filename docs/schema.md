# Datenmodell — v0.2 (Phase-1-Tabellen umgesetzt in db/migrations/)

Gepflegt vom data-engineer. Änderungen zuerst hier, dann als Migration. Begründungen → decisions.md.

Konventionen: alle Beträge `INTEGER` in **Cent** (negativ = Ausgabe/Abfluss). Alle Daten `TEXT` in ISO 8601 (`YYYY-MM-DD`), Timestamps ISO 8601 UTC. `PRAGMA foreign_keys = ON` bei jeder Verbindung.

## schema_migrations (Meta)
Vom Migrations-Runner verwaltet (siehe decisions.md 2026-07-15): `filename TEXT PK`, `applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))`. Migrationen = nummerierte `.sql`-Dateien in `db/migrations/`, beim Serverstart idempotent angewendet.

## accounts
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT NOT NULL | „Girokonto", „FNZ Depot", „Bargeld" |
| type | TEXT NOT NULL | CHECK: 'giro' / 'depot' / 'cash' |
| iban | TEXT NULL | |

## transactions
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| account_id | FK → accounts, NOT NULL | |
| booking_date | TEXT NOT NULL | Buchungstag |
| value_date | TEXT NULL | Wertstellung |
| amount_cents | INTEGER NOT NULL | negativ = Ausgabe |
| currency | TEXT NOT NULL DEFAULT 'EUR' | |
| counterparty | TEXT | Begünstigter / Auftraggeber |
| purpose | TEXT | Verwendungszweck |
| category_id | FK → categories, NULL | NULL = landet in der Unkategorisiert-Queue |
| import_hash | TEXT NOT NULL | SHA-256(booking_date\|amount_cents\|purpose\|counterparty), purpose/counterparty getrimmt, NULL→"". **UNIQUE-Index** `idx_transactions_import_hash` |
| source_file | TEXT | Dateiname des Imports |
| created_at | TEXT NOT NULL | DEFAULT strftime('%Y-%m-%dT%H:%M:%SZ','now') — ISO 8601 UTC |

Indizes: UNIQUE `idx_transactions_import_hash(import_hash)`, `idx_transactions_booking_date(booking_date)`, `idx_transactions_category_id(category_id)`.

## categories
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT NOT NULL UNIQUE | UNIQUE macht den Kategorien-Seed idempotent |
| parent_id | FK → categories, NULL | eine Ebene Verschachtelung reicht |
| kind | TEXT NOT NULL | CHECK: 'income' / 'expense' / 'transfer' — 'transfer' (z. B. Überweisung ans Depot) zählt weder als Einnahme noch als Ausgabe! |

Seed (002_seed.sql): expense = Miete/Wohnen, Lebensmittel, Mobilität, Abos, Freizeit, Sonstiges; income = Gehalt/Minijob, Nachhilfe; transfer = Sparen/Depot. Dazu Default-Konto „Girokonto" (type 'giro'). Keine Seed-Regeln.

## rules
Auto-Kategorisierung. Anwendung: nach `priority` absteigend, erster Treffer gewinnt.
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| priority | INTEGER NOT NULL DEFAULT 0 | Gleichstand: kleinere id zuerst (stabil) |
| field | TEXT NOT NULL | CHECK: 'counterparty' / 'purpose' / 'both' |
| pattern | TEXT NOT NULL | Substring, case-insensitive. Regex nur wenn als `/…/` markiert; ungültige Regex wird übersprungen, crasht nie |
| category_id | FK → categories, NOT NULL | |
| active | INTEGER NOT NULL DEFAULT 1 | |

## goals (Phase 3)
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT NOT NULL | |
| target_cents | INTEGER NOT NULL | |
| target_date | TEXT NULL | |
| created_at | TEXT | |

## goal_allocations (Phase 3)
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| goal_id | FK → goals | |
| month | TEXT | 'YYYY-MM' |
| amount_cents | INTEGER | |

## Phase 4 — erst dann anlegen
- **positions**: isin, name, quantity_micro (INTEGER, Stück × 1 000 000 — Bruchstücke aus Sparplänen!), avg_cost_cents
- **trades**: position_id, date, side ('buy'/'sell'), quantity_micro, price_cents, fees_cents
- **prices**: isin, date, price_cents, source
