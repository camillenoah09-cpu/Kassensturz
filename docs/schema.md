# Datenmodell — Entwurf v0.1

Gepflegt vom data-engineer. Änderungen zuerst hier, dann als Migration. Begründungen → decisions.md.

Konventionen: alle Beträge `INTEGER` in **Cent** (negativ = Ausgabe/Abfluss). Alle Daten `TEXT` in ISO 8601 (`YYYY-MM-DD`).

## accounts
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT NOT NULL | „Girokonto", „FNZ Depot", „Bargeld" |
| type | TEXT | CHECK: 'giro' / 'depot' / 'cash' |
| iban | TEXT NULL | |

## transactions
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| account_id | FK → accounts | |
| booking_date | TEXT NOT NULL | Buchungstag |
| value_date | TEXT NULL | Wertstellung |
| amount_cents | INTEGER NOT NULL | negativ = Ausgabe |
| currency | TEXT DEFAULT 'EUR' | |
| counterparty | TEXT | Begünstigter / Auftraggeber |
| purpose | TEXT | Verwendungszweck |
| category_id | FK → categories, NULL | NULL = landet in der Unkategorisiert-Queue |
| import_hash | TEXT UNIQUE | SHA-256(booking_date\|amount_cents\|purpose\|counterparty) |
| source_file | TEXT | Dateiname des Imports |
| created_at | TEXT | |

## categories
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT NOT NULL | |
| parent_id | FK → categories, NULL | eine Ebene Verschachtelung reicht |
| kind | TEXT | CHECK: 'income' / 'expense' / 'transfer' — 'transfer' (z. B. Überweisung ans Depot) zählt weder als Einnahme noch als Ausgabe! |

## rules
Auto-Kategorisierung. Anwendung: nach `priority` absteigend, erster Treffer gewinnt.
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| priority | INTEGER DEFAULT 0 | |
| field | TEXT | CHECK: 'counterparty' / 'purpose' / 'both' |
| pattern | TEXT NOT NULL | Substring, case-insensitive. Regex nur wenn als `/…/` markiert |
| category_id | FK → categories | |
| active | INTEGER DEFAULT 1 | |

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
