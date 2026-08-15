# PLAN — Kassensturz

**Aktuelle Phase: 7 — Englische Oberfläche (beauftragt 2026-08-15, gebaut, Gate offen).** Phase 6 ist codeseitig fertig, aber noch nicht deployed — die restlichen Schritte kann nur Noah selbst machen (docs/deploy.md). Phase 4 (Depot) hat Noah am 2026-07-17 gestrichen. Phase 3 (Sparziele) ist gebaut und wartet weiter auf Noahs Gate. Phase 5 (KI-Agent) hat Noah am 2026-08-10 beauftragt und läuft seit 2026-08-11 echt. Phase 6 hat Noah am 2026-08-11 beauftragt, fürs Praktikums-Portfolio — sie setzt bewusst noch eine zweite Ausnahme (echter API-Key statt Abo, öffentlich erreichbar) mit derselben engen Begründungspflicht wie Phase 5 (decisions.md).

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

## Phase 5 — KI-Agent (Analyse & Sparpläne)

Von Noah am 2026-08-10 beauftragt, mit vier bewussten Entscheidungen: Sonnet 5 über sein **Claude-Abo** (kein API-Key, kein Secret im Projekt), Datengrenze **Aggregate + Empfängernamen** (keine Verwendungszwecke/IBANs), **Report auf Knopfdruck** statt Chat, und **read-only** — der Agent schlägt vor, geschrieben wird per Klick über die bestehende Goals-API.

- [x] Migration 005 `agent_reports` (additiv), Upsert-Schlüssel `(kind, subject, context_month)`
- [x] `server/src/agent/context.ts` — die einzige Stelle, an der Daten den Mac verlassen; Redaktion vor der Gruppierung, damit Abos mit wechselnder Kundennummer als ein Vertrag erkannt werden
- [x] `client.ts` — Agent SDK abgeriegelt: `tools: []`, `settingSources: []`, `maxTurns: 1`, `permissionMode: 'dontAsk'`, `cwd` = Temp, `ANTHROPIC_API_KEY` aus der Subprozess-Umgebung entfernt
- [x] JSON-Schema-Antwort + eigene Validierung vor dem Speichern (Schema ist eine Anweisung ans Modell, keine Garantie von ihm)
- [x] Analyse-View mit Privacy-Vorschau, `GET /api/agent/reports/:id/context` als Audit-Spur
- [x] 38 neue Tests (348 Server + 82 Web = 430 gesamt, alle grün)

**Gate:** Noah meldet sich neu an, klickt „Analysieren" für einen echten Monat — und die Analyse nennt eine Zahl, die er selbst nachvollziehen kann, ohne dass ein Verwendungszweck oder eine IBAN in der Vorschau auftaucht.

**Stand 2026-08-10:** Gebaut, typgeprüft, 430 Tests grün. Browser-verifiziert gegen eine Wegwerf-DB (`kassensturz-verify`, Ports 3179/5174): Privacy-Grenze am laufenden Server geprüft (kein Verwendungszweck, keine IBAN, kein Kontoname, kein Buchungstag in der Nutzlast), Empfänger-Zusammenführung bestätigt (drei Spotify-Schreibweisen → ein Vertrag, Preiserhöhung 9,99 → 11,99 erkannt), Sparziel-Rate handnachgerechnet (1.200 € bis Juni ab Juli = 100,00 €/Monat, 12 offene Monate). Migration 005 ist auf der echten DB gelaufen (2026-08-10T20:01:04Z), 646 Buchungen unverändert.

**Stand 2026-08-11: erster echter Bericht erzeugt.** Nach Noahs Neuanmeldung lief die Analyse für August 2026 gegen die echte DB durch (~0,43 USD Äquivalent, in `agent_reports` gespeichert). Zahlen stichprobenweise nachgerechnet und korrekt: Saldo +442,84 € (610,00 − 167,16), Juli-Minus −318,11 €, Freizeit 81 % der Ausgaben, Sparquote 72,6 %. Vorzeichen, Deutsch und Design-Regeln eingehalten. Der 503-Pfad bei abgelaufener Anmeldung war vorher live verifiziert.

**Zwei Defekte, die erst echte Daten zeigten — beide gefixt:**
1. **75 von 106 Juli-Buchungen haben kein Empfängerfeld** (VR-Bank-Kreditkarte). Unter einem Sammelnamen führten sie die Empfängerliste an *und* qualifizierten sich als wiederkehrender Vertrag über ~379 €/Monat — ein Händler, den es nicht gibt, der die echten verdrängte. Jetzt eigenes Feld `unnamed_outflow`, aus Empfängern und Wiederkehrern ausgeschlossen, in den Summen weiterhin enthalten (4 neue Tests).
2. **Empfänger-Zahlen zählen alle Abflüsse inkl. Umbuchungen, `expense_cents` nur echte Ausgaben** — die beiden ergänzen sich nicht. Ohne Hinweis hätte das Modell aus der Differenz etwas Falsches gefolgert; steht jetzt als Regel im Prompt. Der erste echte Bericht hat die Unterscheidung korrekt gezogen.

Dazu eine Prompt-Politur: interne englische Feldnamen dürfen nicht in deutschem UI-Text landen (der erste Bericht schrieb „Unnamed-Outflow-Buchungen").

**Offen für das Gate:** ein echtes Sparziel. `goals` hat weiter 0 Zeilen, damit ist die Sparplan-Hälfte des Agenten noch nie gelaufen — und Gate 3 aus Phase 3 ebenfalls offen.

## Phase 6 — Öffentlicher Demo-Deploy

Von Noah am 2026-08-11 beauftragt: die App öffentlich für sein Praktikums-Portfolio zeigen, mit einem echten `@anthropic-ai/sdk`-Pfad statt des Abo-Wegs (er wollte „mit der Claude API" werben können — der Subprocess-Weg aus Phase 5 ist das technisch nicht). Drei bewusste Entscheidungen, ausführlich in decisions.md 2026-08-11: nur Fake-Daten (nie die echte DB — physisch unmöglich, da `data/` gitignored), zweiter Agent-Pfad über echten API-Key nur im Deploy (erstes Secret des Projekts, Noahs Mac setzt es nie), Tageslimit für echte Aufrufe.

- [x] Migration 006 `agent_call_log` (additiv) — Aufruf-Protokoll fürs Tageslimit, getrennt von `agent_reports` weil Upsert Zeilen unterzählen würde
- [x] `server/src/agent/client.ts` zweigeteilt: `runViaApiKey()` (echte Anthropic-API, `output_config.format: json_schema`) vs. `runViaSubscription()` (Phase-5-Abo-Weg unverändert) — Auswahl allein über `ANTHROPIC_API_KEY` gesetzt/nicht gesetzt
- [x] Tageslimit in `routes.ts`, nur im API-Key-Modus scharf (Noahs Abo-Nutzung nie eingeschränkt)
- [x] `server/src/demoSeed.ts` — sechs Monate Fake-Daten, ein Sparziel, zwei handgeschriebene Berichte mit Zahlen, die aus einem echten `buildAgentContext()`-Aufruf gelesen sind (nicht geraten)
- [x] `index.ts`: `process.chdir(ROOT_DIR)`, `HOST`-Env-Var, statisches Ausliefern von `web/dist` bei vorhandenem Build (auto-erkannt, kein Flag)
- [x] `railway.json`, `docs/deploy.md` — Env-Var-Tabelle und die Schritte, die nur Noah selbst machen kann (Account, GitHub-Verknüpfung, API-Key)
- [x] 17 neue Tests (367 Server + 82 Web = 449 gesamt, alle grün)

**Zwei Fehler, die erst ein echter Testlauf des Produktionspfads zeigte — beide gefixt** (Details in decisions.md): ein SPA-Fallback fing versehentlich `/api/*`-Tippfehler ab und lieferte 200 statt 404; der vorbereitete Sparplan-Text behauptete eine Zahlenbeziehung („passt genau"), die in den tatsächlichen Demo-Daten nicht stimmte (150 € ≠ 270 €).

**Stand 2026-08-11:** Code fertig, typgeprüft, 449 Tests grün. Lokal Ende-zu-Ende gegen den echten Aufrufpfad (`npm run start -w server`, nicht nur direktes `tsx`) verifiziert: statisches Ausliefern, `HOST`-Bind, Demo-Seed, 404-Ehrlichkeit, Sparplan-Zahlenkonsistenz. **Noch nicht deployed** — die verbleibenden Schritte (Railway-Account, API-Key erzeugen, Repo verknüpfen) kann nur Noah selbst machen, siehe docs/deploy.md.

## Phase 7 — Englische Oberfläche auf Knopfdruck

Von Noah am 2026-08-15 beauftragt, mit einem konkreten Zweck: Bewerbungen. Wer sich die Demo ansieht, soll sie verstehen können, ohne Deutsch zu sprechen. Das lockert Regel 7 aus CLAUDE.md (Begründung und die vier Einzelentscheidungen: decisions.md 2026-08-15). Umfang von Noah gewählt: **nur die Oberfläche**; Demo startet auf Englisch, sein Rechner weiter auf Deutsch.

- [x] `web/src/i18n/` — Katalog (`messages.ts`, deutscher Katalog ist die Quelle, `type Messages = typeof de` erzwingt Vollständigkeit im Englischen), Sprach-Kontext mit gebundenen Formatierern (`context.tsx`), Anzeige-Übersetzung für Seed-Kategorien (`categories.ts`) und das generische Import-Preset (`presets.ts`)
- [x] `format.ts` / `month.ts` / `chartData.ts` locale-fähig, überall `lang = "de"` als Default — der Aufrufvertrag von vor Phase 7 bleibt gültig, alle 449 Alt-Tests laufen unverändert
- [x] Alle sechs Views, `App.tsx` und `CategoryOptions.tsx` auf den Katalog umgestellt; Umschalter (DE|EN) unter der Navigation
- [x] `GET /api/config` + `KASSENSTURZ_DEFAULT_LANG`; Auflösung vor dem ersten Rendern, `localStorage`-Wahl gewinnt
- [x] 37 neue Tests (373 Server + 113 Web = 486 gesamt, alle grün)

**Gate:** Noah öffnet die Demo-URL in einem frischen Browser-Profil, sieht Englisch, gibt sie jemandem ohne Deutschkenntnisse — und die Person kommt durch Dashboard, Sparziele und Import, ohne zu fragen, was ein Wort bedeutet.

**Stand 2026-08-15:** Gebaut, typgeprüft, 486 Tests grün, Produktions-Build sauber. Verifiziert gegen den **echten Aufrufpfad** (`npm run start -w server` mit gebautem `web/dist`, Wegwerf-DB, `DEMO_SEED=true`, `KASSENSTURZ_DEFAULT_LANG=en`, Port 3179), im Browser automatisiert über alle sechs Views: Erstaufruf englisch (`html lang="en"`, keine deutsche Zwischenanzeige), Beträge `€2,100.00` vs. `2.100,00 €`, Monatsnamen und Achsenkürzel übersetzt, Seed-Kategorien als „Rent & housing"/„Groceries", Umschalten in beide Richtungen, Wahl überlebt den Reload und schlägt den Server-Default. Der 404-Pfad aus Phase 6 (`/api/<tippfehler>`) ist unverändert ehrlich.

**Zwei Funde, die erst der laufende Browser zeigte — beide gefixt:**
1. **Der Umschalter lag unter dem Seitenende.** `.frame` streckt die Sidebar auf volle Dokumenthöhe, `margin-top: auto` parkte den Schalter also unterhalb des sichtbaren Bereichs — genau dort, wo ihn niemand sucht, der ihn braucht. Sitzt jetzt direkt unter der Navigation.
2. **„1 savings goals" / „1 Sparziele".** Die Zähl-Zeile in der Privacy-Vorschau beugte nicht; im Deutschen war das schon vor Phase 7 falsch. Jetzt Ein-/Mehrzahl in beiden Sprachen, mit Test.

- [x] **Nachtrag, direkt danach beauftragt: die Demo-Daten selbst.** `seedDemoData()` schreibt Empfänger, Verwendungszwecke, den Sparziel-Namen und die zwei vorbereiteten Berichte in der Startsprache des Deploys; `server/src/lib/lang.ts` ist die gemeinsame Quelle für Seed und `GET /api/config`. Kategorien und Konten bleiben in der DB deutsch und werden beim Rendern übersetzt (`i18n/accounts.ts` neu fürs „Girokonto"). 10 weitere Tests (381 Server + 115 Web = **496 gesamt**), darunter der Vergleich aller Beträge deutscher vs. englischer Seed — übersetzt werden Wörter, nie Werte. Verifiziert: „Example Supermarket"/„Salary" in der Liste, „Emergency fund" als Ziel, „Current account" im Import, und der vorbereitete Bericht englisch mit `€1,073.02` statt `1.073,02 €`.

**Bewusst deutsch geblieben** (Umfang „nur Oberfläche", decisions.md): Berichte, die das **Modell** erzeugt hat (die handgeschriebenen Demo-Berichte dagegen gibt es zweisprachig — der Unterschied ist im Nachtrag begründet), Server-Fehlermeldungen, eigene Kategorie- und Kontonamen sowie die CSV-Kopfzeile im generischen Preset. Der letzte Punkt ist keine Lücke, sondern nötig: übersetzt beschriebe sie eine Datei, die keine Bank exportiert.

## Später (nicht anfangen)

- **Depot (FNZ) — von Noah am 2026-07-17 gestrichen, nicht gebaut.** Umfasste: `positions`/`trades`/`prices` (Entwurf steht weiter in docs/schema.md), FNZ-Import (Format nie angesehen — falls es je kommt: erst echten Export ansehen, dann Parser, nicht raten), Gesamtvermögens-Kurve. Die Kurs-Frage ist bereits entschieden und bleibt gültig, falls das Thema zurückkehrt (decisions.md 2026-07-17: kein externer Fetch).
- FinTS/HBCI-Bankanbindung statt CSV
- Count-Endpoint für den Unkategorisiert-Badge (UI lädt derzeit die volle Liste nur für die Anzahl)
- Zuweisung für andere Monate als den laufenden (UI kann nur `currentMonth`). Achtung: Das Was-wäre-wenn ignoriert künftige Zuweisungen bewusst — sobald die UI sie anlegen kann, weicht die Projektion um einen Monat ab (api.md) und muss mitgezogen werden.
- Budgets pro Kategorie mit Warnschwellen
- KI-Fallback für die Unkategorisiert-Queue. **Achtung:** CLAUDE.md Regel 5 schließt KI-Kategorisierung weiterhin aus — Phase 5 hat daran nichts geändert, der Agent analysiert und berät nur. Wer das hier anfängt, ändert erst die Regel (mit Begründung in decisions.md), dann den Code.
- Monatsreport-Export (PDF/CSV)
- Tauri-Wrapper als native Mac-App

## Entscheidungslog

→ `docs/decisions.md`
