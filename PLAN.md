# PLAN — Kassensturz

**Aktuelle Phase: 1**

## Phase 1 — Datenkern (das Fundament)

Ziel: echte Kontodaten liegen sauber, dedupliziert und kategorisiert in SQLite.

- [x] Projekt-Setup: Vite+React+TS (`web/`), Hono+better-sqlite3 (`server/`), Vitest, concurrently
- [x] Schema aus `docs/schema.md` als Migration umsetzen
- [x] Generischer CSV-Import: Encoding-Erkennung, deutsche Zahlen-/Datumsformate, bankspezifisches Spalten-Mapping als Konfig-Objekt (nicht hardcoden)
- [x] Dedup per `import_hash` (pro Konto, mit Occurrence-Zähler für echte Doppelbuchungen — siehe decisions.md)
- [x] Regel-Engine für Auto-Kategorisierung + Seed mit Standardkategorien (Miete/Wohnen, Lebensmittel, Mobilität, Abos, Freizeit, Gehalt/Minijob, Nachhilfe, Sparen/Depot, Sonstiges)
- [x] Minimal-UI: CSV hochladen → Transaktionsliste → Unkategorisiert-Queue mit „Regel anlegen"-Klick

**Gate (binär):** Noah importiert einen echten Kontoauszug **zweimal** → keine Dubletten, ≥80 % automatisch kategorisiert, der Rest in <5 Min per Regel-Klicks erledigt.
Ja → Phase 2. Nein → Import/Regeln schärfen, nichts Neues anfangen.

**Stand 2026-07-15:** Alle Punkte gebaut, reviewt (2 Reviews, alle Findings gefixt), QA grün (99 Tests, Gate-Ablauf Ende-zu-Ende über echte API und im Browser verifiziert). **Gate wartet auf Noah:** echten Kontoauszug 2× importieren — Achtung, die Bank-Presets (Sparkasse/ING) sind unverifizierte Annahmen; bei „Kopfzeile nicht gefunden" anonymisierten Export liefern statt raten (Presets: `server/src/import/presets.ts`).

## Phase 2 — Monatsansicht & Dashboard

- [ ] Monats-View: Einnahmen, Ausgaben, Saldo, Sparquote, Kategorien-Breakdown
- [ ] Monatsvergleich (Balken) und Kategorie-Trends (Linien) mit Recharts
- [ ] Monat-Navigation + Jahresübersicht

**Gate:** Ein Blick beantwortet „Wo steht der Monat, und was frisst das Geld?" — ohne einen einzigen Klick.

## Phase 3 — Sparziele

- [ ] `goals` + `goal_allocations`: Zielbetrag, Zieldatum, daraus berechnete nötige Monatsrate
- [ ] Fortschrittsanzeige + Was-wäre-wenn (Rate ändern → neues Zieldatum live)
- [ ] Monatliche Zuweisung aus dem Monatsüberschuss

**Gate:** Ein reales Sparziel von Noah ist angelegt und die berechnete Monatsrate stimmt handnachgerechnet.

## Phase 4 — Depot (FNZ)

- [ ] `positions` / `trades` / `prices` aktivieren (Schema-Entwurf steht in docs/schema.md)
- [ ] Import: erst echten FNZ-/Broker-CSV-Export anschauen, dann Parser — nicht raten
- [ ] Kurs-Update: Entscheidung offen (manuell vs. Fetch) — Optionen recherchieren, in decisions.md festhalten
- [ ] Gesamtvermögen: Konto + Depot in einer Kurve

**Gate:** Depotwert in der App = Depotwert im Broker (± Kursstand des Tages).

## Später (nicht anfangen)

- FinTS/HBCI-Bankanbindung statt CSV
- Count-Endpoint für den Unkategorisiert-Badge (UI lädt derzeit die volle Liste nur für die Anzahl)
- Budgets pro Kategorie mit Warnschwellen
- KI-Fallback für die Unkategorisiert-Queue
- Monatsreport-Export (PDF/CSV)
- Tauri-Wrapper als native Mac-App

## Entscheidungslog

→ `docs/decisions.md`
