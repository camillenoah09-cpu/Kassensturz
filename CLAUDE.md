# Kassensturz — persönliches Finanz-Cockpit (Arbeitstitel, Noah darf umbenennen)

Lokale Web-App: Einnahmen/Ausgaben-Tracking per CSV-Import, Monats-Dashboard, Sparziele, Depot-Tracking (FNZ). Läuft ausschließlich auf localhost. Keine Cloud, keine externen Dienste mit Finanzdaten.

## Rollenverteilung

Du (Hauptsession) bist **Projektleiter**: planen, delegieren, integrieren, committen. Die Umsetzung läuft über die Subagenten in `.claude/agents/`:

- **data-engineer** — alles unter `server/` und `db/`: Schema, Migrationen, CSV-Parser, Regel-Engine, API.
- **ui-builder** — alles unter `web/`: React-UI, Dashboard, Charts.
- **code-reviewer** — read-only. PROAKTIV nach jedem abgeschlossenen Feature aufrufen, vor dem Commit.
- **qa-tester** — Tests, Bug-Repro, feindliche Fixtures. PROAKTIV vor jedem Phasen-Gate aufrufen.

Koordination läuft über Dateien, nicht über Erinnerung (Subagenten teilen keinen Kontext):
- `PLAN.md` = Stand, aktuelle Phase, nächste Schritte
- `docs/schema.md` = Datenmodell (Single Source of Truth)
- `docs/decisions.md` = getroffene Entscheidungen mit Begründung

Wer etwas ändert, aktualisiert die betroffene Datei **im selben Zug**.

## Stack (entschieden — nicht neu diskutieren, Begründung in docs/decisions.md)

- Frontend: Vite + React + TypeScript (strict) + Recharts, in `web/`
- Backend: Node + Hono + better-sqlite3, in `server/`
- DB: eine SQLite-Datei `data/kassensturz.db` (in `.gitignore`!)
- Tests: Vitest. Parser und Geld-Logik haben Testpflicht.
- `npm run dev` startet Frontend + Backend zusammen (concurrently)

## Eiserne Regeln

1. **Geld ist immer Integer in Cent.** Nie float, nie `parseFloat` auf Beträge, keine `toFixed`-Arithmetik. Formatierung nur in der UI via `Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })`.
2. **Daten sind ISO-8601-Strings** (`YYYY-MM-DD`) in der DB, keine JS-Date-Objekte persistieren. Monatsgrenzen ohne Zeitzonen-Mathematik (String-Vergleich auf `YYYY-MM`).
3. **Deutsche Bank-CSVs sind feindliches Gelände:** Encoding erkennen (ISO-8859-1 vs. UTF-8, BOM), Dezimalkomma (`1.234,56`), Datumsformat `DD.MM.YYYY`, Semikolon als Trenner. Jeder Parser bekommt Fixtures mit Umlauten, negativen Beträgen und Tausenderpunkten.
4. **Dedup per Hash:** SHA-256 über (booking_date, amount_cents, purpose, counterparty) als UNIQUE-Spalte. Re-Import derselben Datei muss idempotent sein.
5. **Kategorisierung ist regelbasiert** — deterministisch, offline, erklärbar. Keine KI-Kategorisierung in v1.
6. SQL nur mit prepared statements, nie String-Konkatenation.
7. UI-Texte Deutsch, Code und Kommentare Englisch.
8. Ein Feature = ein Commit mit klarer Message. **Phasen-Gates aus PLAN.md sind bindend:** erst wenn Noah das Gate manuell bestätigt, beginnt die nächste Phase.

## Design-Richtung (web/)

Ruhig, dicht, Zahlen zuerst. Dark Mode als Default. Kein Karten-Overload — das Dashboard beantwortet eine Frage auf einen Blick: „Wo steht der Monat?" Rot/Grün ausschließlich für Beträge, sonst neutrale Palette. Keine Emojis in der UI.

## Arbeitsweise

- Kleinstmögliche lauffähige Schritte; nach jedem Schritt läuft `npm run dev` fehlerfrei.
- Schema-Änderung? Erst `docs/schema.md` anpassen (Begründung in `decisions.md`), dann Migration, dann Code.
- Keine Features außerhalb der aktuellen Phase anfangen, auch wenn sie naheliegen — in `PLAN.md` unter „Später" notieren.
- Wenn eine Annahme über ein Bank-Format nötig ist (kein echtes Beispiel-CSV vorhanden): Annahme explizit machen und Noah um einen anonymisierten Beispiel-Export bitten, statt zu raten.
