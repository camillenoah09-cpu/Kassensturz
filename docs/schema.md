# Datenmodell — v0.5 (Phase-1-Tabellen umgesetzt in db/migrations/; Konto-Typ 'credit' via Migration 003; goals + goal_allocations via Migration 004, 2026-07-16)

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

## goals (Phase 3 — umgesetzt in Migration 004, 2026-07-16)
| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT NOT NULL | Anzeigename, getrimmt gespeichert |
| target_cents | INTEGER NOT NULL | CHECK: `target_cents > 0` — ein Ziel über 0 € ist kein Ziel; garantiert außerdem, dass `progress = saved/target` nie durch 0 teilt |
| target_date | TEXT NULL | ISO `YYYY-MM-DD`. NULL = Ziel ohne Termin → keine Monatsrate berechenbar |
| created_at | TEXT NOT NULL | DEFAULT strftime('%Y-%m-%dT%H:%M:%SZ','now') — ISO 8601 UTC, wie transactions |

## goal_allocations (Phase 3 — umgesetzt in Migration 004, 2026-07-16)
Monatliche Zuweisung aus dem Überschuss. **Pro Ziel und Monat genau eine Zeile** — eine Korrektur ist ein Update, keine Zweitzeile.

| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| goal_id | INTEGER NOT NULL | FK → goals(id) **ON DELETE CASCADE** — Zuweisungen ohne Ziel sind sinnlos, das Löschen eines Ziels räumt sie mit ab |
| month | TEXT NOT NULL | 'YYYY-MM'. CHECK: `month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'` |
| amount_cents | INTEGER NOT NULL | CHECK: `amount_cents > 0` — siehe Semantik unten |

Index: UNIQUE `idx_goal_allocations_goal_month(goal_id, month)` — trägt den Upsert (`INSERT … ON CONFLICT(goal_id, month) DO UPDATE`) und deckt als Präfix auch die Suche nach `goal_id` ab (kein zweiter Index nötig).

Semantik:
- **`amount_cents > 0`**: 0 ist keine Zuweisung, sondern deren Abwesenheit — die API löscht die Zeile bei `amountCents: 0`, negative Beträge lehnt sie mit 400 ab. Der CHECK schreibt genau diesen Vertrag in die DB (Defense in depth), damit „keine Zuweisung" genau eine Darstellung hat (keine Zeile) statt zwei (keine Zeile *oder* 0-Zeile).
- **`month` ist der Zuweisungs-Monat, nicht das Buchungsdatum**: Zuweisungen sind Absichten aus dem Monatsüberschuss, keine Transaktionen. Es gibt (in Phase 3) bewusst keine FK-Verknüpfung zu `transactions`.
- Das CHECK auf `month` ist ein Format-, kein Kalender-Check: GLOB kann `2026-13` nicht ausschließen. Die API validiert zusätzlich per `MONTH_RE` (Monat 01–12).

Migration 004 ist rein additiv (nur CREATE TABLE/INDEX), also **ohne** `-- runner:foreign_keys=off`-Marker: es wird keine bestehende Tabelle neu gebaut.

## agent_reports (Phase 5 — umgesetzt in Migration 005, 2026-08-10)
Zwischenspeicher für die Berichte des KI-Agenten. Ein Bericht ist ein **Zustand pro (Art, Gegenstand, Kontextmonat)**, kein Verlauf: „Analyse für Juli 2026" gibt es genau einmal, ein Neu-Erzeugen überschreibt sie per Upsert. Grund: jede Erzeugung kostet Abo-Kontingent, und niemand hat je gefragt „was stand da vorher?" — dieselbe Abwägung wie bei `goal_allocations`.

| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| kind | TEXT NOT NULL | CHECK: 'month' / 'goal' |
| subject | TEXT NOT NULL | bei kind='month' der Monat `YYYY-MM`, bei kind='goal' die `goals.id` als Text. **Bewusst kein FK** — siehe unten |
| context_month | TEXT NOT NULL | Monat, gegen den gerechnet wurde. CHECK: `GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'` |
| body_json | TEXT NOT NULL | Die Antwort des Modells, validiert gegen das JSON-Schema aus `server/src/agent/schemas.ts` |
| context_json | TEXT NOT NULL | **Exakt die Nutzlast, die den Mac verlassen hat.** Kein Debug-Feld, sondern die Prüfbarkeit der Privacy-Zusage: Noah kann jederzeit nachlesen, was gesendet wurde |
| model | TEXT NOT NULL | z. B. 'claude-sonnet-5' — ein Bericht ist nur im Kontext seines Modells zu lesen |
| cost_usd_micros | INTEGER NOT NULL DEFAULT 0 | Geschätzte Äquivalenzkosten in Millionstel USD. **Kein Geldbetrag im Sinn von Regel 1** (nicht EUR, keine Buchung, wird nie verrechnet) — Integer trotzdem, weil Float-Cent-Drift auch bei Schätzungen nichts zu suchen hat. Läuft über Noahs Abo, ist also keine echte Rechnung |
| created_at | TEXT NOT NULL | DEFAULT strftime('%Y-%m-%dT%H:%M:%SZ','now') |

Index: UNIQUE `idx_agent_reports_kind_subject_month(kind, subject, context_month)` — trägt den Upsert und deckt als Präfix die Suche nach `kind` ab.

Semantik:
- **`subject` ist bewusst TEXT ohne FK**, obwohl es bei `kind='goal'` eine `goals.id` enthält. Ein FK ginge nur mit zwei Spalten (eine pro Art), von denen immer eine NULL wäre — das erkauft Referenzintegrität mit einem Schema, das den Normalfall verzerrt. Preis, bewusst akzeptiert: löscht Noah ein Sparziel, bleibt sein Bericht verwaist. Die API filtert solche Berichte beim Lesen heraus (LEFT JOIN auf goals), sie sind also unsichtbar, nicht falsch.
- **`context_month` ist Teil des Schlüssels**, nicht nur Metadatum: derselbe Sparplan im August gerechnet ist ein anderer Bericht als im Juli (andere Restmonate, andere Rate). Ohne den Monat im Schlüssel würde ein August-Klick still die Juli-Analyse überschreiben.
- Migration 005 ist rein additiv (nur CREATE TABLE/INDEX), also **ohne** `-- runner:foreign_keys=off`-Marker.

## agent_call_log (Phase 6 — umgesetzt in Migration 006, 2026-08-11)
Insert-only-Protokoll jedes **tatsächlichen** Modellaufrufs — Grundlage für das Tagesbudget im öffentlichen Demo-Deploy.

| Spalte | Typ | Notiz |
|---|---|---|
| id | INTEGER PK | |
| created_at | TEXT NOT NULL | DEFAULT strftime('%Y-%m-%dT%H:%M:%SZ','now') |

Warum getrennt von `agent_reports`: Berichte werden per Upsert überschrieben (decisions.md 2026-08-10) — ein zweites „Neu erzeugen" für denselben Monat legt keine neue Zeile an, kostet aber einen echten Aufruf. Ein Zeilenzählen in `agent_reports` würde das Tagesbudget also unterzählen. Diese Tabelle zählt Aufrufe, nicht Berichte. Relevant erst, seit ein Aufruf echtes Geld kosten kann (decisions.md 2026-08-11: der öffentliche Demo-Deploy zahlt per Token über einen API-Key, nicht über ein Abo).

## Depot — GESTRICHEN (Noah, 2026-07-17), nie gebaut

Der Entwurf bleibt als Notiz stehen, falls das Thema zurückkehrt — er ist **nicht** umgesetzt, es gibt keine Migration dafür. Wer ihn wiederbelebt: erst Noahs echten FNZ-Export ansehen, dann den Parser (PLAN.md „Später"), und die Kurs-Entscheidung von 2026-07-17 lesen (kein externer Fetch).

- **positions**: isin, name, quantity_micro (INTEGER, Stück × 1 000 000 — Bruchstücke aus Sparplänen!), avg_cost_cents
- **trades**: position_id, date, side ('buy'/'sell'), quantity_micro, price_cents, fees_cents
- **prices**: isin, date, price_cents, source
