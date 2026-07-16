# Datenmodell — v0.4 (Phase-1-Tabellen umgesetzt in db/migrations/; Konto-Typ 'credit' via Migration 003, 2026-07-16)

Gepflegt vom data-engineer. Änderungen zuerst hier, dann als Migration. Begründungen → decisions.md.

Konventionen: alle Beträge `INTEGER` in **Cent** (negativ = Ausgabe/Abfluss). Alle Daten `TEXT` in ISO 8601 (`YYYY-MM-DD`), Timestamps ISO 8601 UTC. `PRAGMA foreign_keys = ON` bei jeder Verbindung.

## schema_migrations (Meta)
Vom Migrations-Runner verwaltet (siehe decisions.md 2026-07-15): `filename TEXT PK`, `applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))`. Migrationen = nummerierte `.sql`-Dateien in `db/migrations/`, beim Serverstart idempotent angewendet.

Table-Rebuild-Migrationen (SQLite kann CHECK/Spalten-Constraints nicht ändern) tragen die Marker-Zeile `-- runner:foreign_keys=off`: der Runner schaltet dafür `PRAGMA foreign_keys` **vor** der Migrations-Transaktion aus und verifiziert mit `PRAGMA foreign_key_check` **vor** dem Commit — jede Verletzung wirft und rollt zurück (decisions.md 2026-07-16).

## accounts
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT NOT NULL | „Girokonto", „FNZ Depot", „Bargeld", „Kreditkarte" |
| type | TEXT NOT NULL | CHECK: 'giro' / 'depot' / 'cash' / 'credit' — 'credit' seit Migration 003 (Table-Rebuild, Phase 2b) |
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
| import_hash | TEXT NOT NULL | Dedup-Hash, Spezifikation siehe unten. **UNIQUE zusammen mit account_id** (`idx_transactions_account_import_hash`) |
| source_file | TEXT | Dateiname des Imports |
| created_at | TEXT NOT NULL | DEFAULT strftime('%Y-%m-%dT%H:%M:%SZ','now') — ISO 8601 UTC |

Indizes: UNIQUE `idx_transactions_account_import_hash(account_id, import_hash)`, `idx_transactions_booking_date(booking_date)`, `idx_transactions_category_id(category_id)`.

### import_hash — Dedup-Spezifikation (implementiert in server/src/lib/hash.ts)

Payload = fünf Felder, mit `|` verbunden, SHA-256 (hex) über die UTF-8-Bytes:

1. `booking_date` (ISO `YYYY-MM-DD`)
2. `amount_cents` (Dezimalstring)
3. `purpose` — NULL→`""`, getrimmt, dann **escaped**
4. `counterparty` — NULL→`""`, getrimmt, dann **escaped**
5. `occ` — 1-basierter Occurrence-Zähler identischer (booking_date, amount_cents, purpose, counterparty)-Tupel innerhalb **einer** Import-Datei

Escaping pro Textfeld: erst `\` → `\\`, dann `|` → `\|`. Damit ist die Payload eindeutig — `|` im Feldinhalt kann nicht mit dem Feldtrenner kollidieren (purpose=`a` + counterparty=`b|c` ≠ purpose=`a|b` + counterparty=`c`).

Semantik:
- **Dedup gilt pro Konto**: UNIQUE über `(account_id, import_hash)`. Dieselbe Buchung auf einem zweiten Konto ist eine eigene Transaktion.
- **Exakte Duplikate innerhalb einer Datei sind echte Buchungen** (zweimal derselbe Kartenkauf am selben Tag): `occ` unterscheidet sie (1. Vorkommen occ=1, 2. Vorkommen occ=2, …).
- **Duplikate zwischen Importen bleiben Duplikate**: Re-Import derselben Datei erzeugt dieselben occ-Werte → dieselben Hashes → idempotent (Testfall, kein Versprechen).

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
| pattern | TEXT NOT NULL | Substring, case-insensitive. Regex nur wenn als `/…/` markiert; ungültige Regex lehnt POST /api/rules mit 400 ab, die Engine überspringt sie zusätzlich (Defense in depth), crasht nie |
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
