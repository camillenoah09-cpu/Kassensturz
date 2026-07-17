# PLAN — Kassensturz

**Aktuelle Phase: 3 — die letzte.** Phase 4 (Depot) hat Noah am 2026-07-17 gestrichen; mit Gate 3 ist Kassensturz fertig geplant. Alles Weitere steht unter „Später" und wird nur auf Noahs Ansage angefangen.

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

**Gate bestanden — von Noah bestätigt am 2026-07-16** (echter Kontoauszug, 2× Import ohne Dubletten, Kategorisierung per Regel-Klicks). Gebaut, reviewt und QA-geprüft mit 99 Tests; Details siehe Commits.

## Phase 2 — Monatsansicht & Dashboard

- [x] Monats-View: Einnahmen, Ausgaben, Saldo, Sparquote, Kategorien-Breakdown
- [x] Monatsvergleich (Balken) und Kategorie-Trends (Linien) mit Recharts
- [x] Monat-Navigation + Jahresübersicht

**Gate:** Ein Blick beantwortet „Wo steht der Monat, und was frisst das Geld?" — ohne einen einzigen Klick.

**Stand 2026-07-16:** Alles gebaut (Dashboard ist Default-View), reviewt (Findings gefixt, u. a. Erstattungs-Monate im Trend korrekt unter null statt als Phantom-Ausgabe), QA grün (153 Tests inkl. adversarialer Summen-Nachrechnung; Lese-Smoke gegen echte DB: 20/20 Invarianten). Browser-verifiziert gegen echte Juni-Daten. **Gate von Noah bestätigt am 2026-07-16 — mit Änderungswunsch → Phase 2b.**

## Phase 2b — Kreditkarte & eigene Kategorien (Noahs Gate-2-Feedback)

Kontext: Noahs „Sparen/Depot"-Umbuchungen gehen real auf seine Kreditkarte (Online-Zahlungen). Damit das Bild stimmt: Kreditkarte als eigenes Konto mit eigenem CSV-Import (KK-Ausgaben = echte Ausgaben), Umbuchungen differenzierbar (Sparkonto vs. Kreditkarten-Aufladung), bestehende Buchungen umkategorisierbar.

- [x] Konto-Typ 'credit' (Migration 003, auf echter DB gelaufen und verifiziert; Backup in data/) + Konto-Anlage in der UI
- [x] Eigene Kategorien anlegen (POST /api/categories + UI), v. a. weitere transfer-Kategorien wie „Kreditkarte (Aufladung)"
- [x] Nachträgliches Umkategorisieren in der Transaktionsliste (Kategorie-Zelle editierbar, auch zurück auf „keine")
- [x] Kreditkarten-CSV-Preset „vr-bank": gegen Noahs echte Kopfzeile gebaut (Semikolon + Tab, UTF-8/UTF-16/Latin-1); falsches Preset → klarer 400 mit Preset-Vorschlag

**Gate:** Noah legt sein Kreditkarten-Konto + eine eigene transfer-Kategorie an, kategorisiert die bestehenden KK-Aufladungen um und importiert einen echten KK-Auszug. Danach: Giro→KK-Umbuchung bleibt neutral, KK-Ausgaben erscheinen als Ausgaben im Dashboard-Gesamtbild.

**Stand 2026-07-16:** Gebaut, reviewt (alle Findings gefixt), QA grün (195 Tests gesamt, inkl. E2E-Gate-Szenario). Kompletter Flow browser-verifiziert gegen Wegwerf-DB (KASSENSTURZ_DB). **Gate von Noah bestätigt am 2026-07-16** (echter Kreditkarten-Export importiert).

## Phase 3 — Sparziele

- [x] `goals` + `goal_allocations` (Migration 004, additiv): Zielbetrag, Zieldatum, daraus berechnete nötige Monatsrate
- [x] Fortschrittsanzeige + Was-wäre-wenn (Rate ändern → neues Zieldatum live)
- [x] Monatliche Zuweisung aus dem Monatsüberschuss (Überschuss als Orientierung eingeblendet)

**Gate:** Ein reales Sparziel von Noah ist angelegt und die berechnete Monatsrate stimmt handnachgerechnet.

**Stand 2026-07-17:** Gebaut, reviewt, QA grün (392 Tests: 310 Server + 82 Web). Das Review fand den Gate-Killer: das Rest-Fenster war exklusiv des laufenden Monats → 109,10 € statt handgerechneter 100,00 €. Korrigiert und als Entscheidung dokumentiert (decisions.md 2026-07-17): **Rest-Fenster = alle Monate von currentMonth bis Zielmonat ohne Zuweisung.** QA-Kern-Invariante bewiesen: „Wer die angezeigte Rate zahlt, erreicht das Ziel" (9 Konstellationen, Rate steigt nie, unteilbare Beträge landen exakt). Browser-verifiziert gegen Wegwerf-DB: Ziel „1.200 € bis Juni 2027" → „100,00 €/Monat, noch 12 offene Monate"; nach Zuweisung von 100 € bleibt die Rate bei 100,00 € (11 offene Monate); Was-wäre-wenn mit 150 € → Februar 2027. Echte DB unangetastet (542 Buchungen, 0 Ziele). **Gate wartet auf Noah.**

## Später (nicht anfangen)

- **Depot (FNZ) — von Noah am 2026-07-17 gestrichen, nicht gebaut.** Umfasste: `positions`/`trades`/`prices` (Entwurf steht weiter in docs/schema.md), FNZ-Import (Format nie angesehen — falls es je kommt: erst echten Export ansehen, dann Parser, nicht raten), Gesamtvermögens-Kurve. Die Kurs-Frage ist bereits entschieden und bleibt gültig, falls das Thema zurückkehrt (decisions.md 2026-07-17: kein externer Fetch).
- FinTS/HBCI-Bankanbindung statt CSV
- Count-Endpoint für den Unkategorisiert-Badge (UI lädt derzeit die volle Liste nur für die Anzahl)
- Zuweisung für andere Monate als den laufenden (UI kann nur `currentMonth`). Achtung: Das Was-wäre-wenn ignoriert künftige Zuweisungen bewusst — sobald die UI sie anlegen kann, weicht die Projektion um einen Monat ab (api.md) und muss mitgezogen werden.
- Budgets pro Kategorie mit Warnschwellen
- KI-Fallback für die Unkategorisiert-Queue
- Monatsreport-Export (PDF/CSV)
- Tauri-Wrapper als native Mac-App

## Entscheidungslog

→ `docs/decisions.md`
