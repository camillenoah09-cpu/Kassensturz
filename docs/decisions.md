# Entscheidungslog

Format: Datum — Entscheidung. Warum. Was verworfen wurde und weshalb.

**2026-07-14 — Stack: Vite+React+TS / Hono+better-sqlite3 / lokale SQLite-Datei.**
Warum: null laufende Kosten, Finanzdaten verlassen den Mac nie, kein Deploy- oder Review-Zwang, mit Claude Code schnell iterierbar. Verworfen: Tauri (Rust-Toolchain = Friktion für v1; als Wrapper später möglich), SQLite-wasm im Browser (Persistenz über OPFS fragil, Backup unklar), Cloud-Backend (Kosten + Privacy-Risiko ohne Nutzen für Single-User).

**2026-07-14 — Geld als Integer-Cent statt float.**
Warum: IEEE-754-Floats machen 0.1 + 0.2 ≠ 0.3; über hunderte Buchungen driften Summen um Cents und das Dashboard lügt. Integer-Arithmetik ist exakt, Formatierung ist reine UI-Sache.

**2026-07-14 — CSV-Import statt Bank-API (FinTS/HBCI) in v1.**
Warum: FinTS bedeutet TAN-Flows, Bibliotheks-Pflege und Bank-Eigenheiten — verletzt „low maintenance". CSV-Export kann jede deutsche Bank; Aufwand für Noah: ~2 Minuten pro Monat. FinTS bleibt „Später"-Kandidat, das Datenmodell ist darauf vorbereitet (Import ist nur eine weitere Quelle, die transactions schreibt).

**2026-07-14 — Regelbasierte Kategorisierung statt KI in v1.**
Warum: deterministisch, offline, kostenlos, erklärbar. 80–90 % der Buchungen sind wiederkehrend (Miete, REWE, Spotify, Gehalt) — Substring-Regeln reichen. KI später höchstens als Fallback für die Rest-Queue, nie als Primärmechanismus.

**2026-07-14 — 'transfer' als eigene Kategorien-Art.**
Warum: Überweisungen ans eigene Depot oder zwischen Konten sind weder Einnahme noch Ausgabe. Ohne diese Unterscheidung ist jede Sparquote falsch — der klassische Anfängerfehler in Finanz-Apps.

**2026-07-15 — Migrations-Mechanismus: nummerierte .sql-Dateien in `db/migrations/`, getrackt über `schema_migrations`, angewendet beim Serverstart.**
Warum: reines SQL bleibt lesbar und diff-bar, der Runner ist ~30 Zeilen (Dateien sortiert lesen, jede offene Migration in einer Transaktion ausführen, Dateiname in `schema_migrations` festhalten — idempotent, getestet). Kein Down-Migration-Support: Single-User-App mit lokaler DB, „zurück" = Backup einspielen. Verworfen: Migrations-Frameworks (knex/drizzle-kit — Dependency-Gewicht ohne Nutzen bei einer Handvoll Tabellen), Schema-Sync per `CREATE TABLE IF NOT EXISTS` im Code (verliert Historie, macht spätere ALTERs undefinierbar).

**2026-07-15 — CSV-Presets sind Annahmen; Spalten-Mapping als Konfig-Objekt, Header-Erkennung per Spaltenname.**
Es lag **kein echtes Beispiel-CSV** vor. Die Presets „Sparkasse (CAMT-Format)" und „ING" in `server/src/import/presets.ts` basieren auf öffentlich dokumentierten Header-Namen und sind **unverifiziert** — Noah soll vor dem ersten echten Import einen anonymisierten Export liefern, dann werden die Presets gegen die Realität geprüft (Gate von Phase 1 erzwingt das ohnehin). Architektur darauf ausgelegt: ein neues Bank-Format = ein neues Konfig-Objekt (id, label, delimiter, dateFormat, columns), null Parser-Code. Spalten werden per Header-Name aufgelöst, nicht per Index; die Kopfzeile wird durch Scannen gefunden (überspringt Bank-Präambeln wie bei ING); fehlende optionale Spalten → leer. Zusatzannahmen, ebenfalls zu verifizieren: 2-stellige Jahre (`DD.MM.YY`, z. B. Sparkasse) werden als `20YY` interpretiert; Beträge nur mit führendem Vorzeichen (kein nachgestelltes Minus). Verworfen: Format-Autodetektion (rät im Zweifel falsch und verschleiert Fehler — lieber expliziter „Kopfzeile nicht gefunden"-Fehler), hartkodierte Spaltenindizes (bricht bei jeder Export-Variante).

**2026-07-15 — Server-Port 3178 fest, Bind auf localhost; npm-Workspaces `["server", "web"]`.**
Warum: fester Port = der ui-builder kann die Base-URL hart verdrahten (Vertrag in docs/api.md), localhost-Bind = Finanzdaten sind nie im Netz erreichbar. Root-Scripts: `npm run dev` startet beide Workspaces via concurrently (bewusst ohne `--kill-others-on-fail`, damit `dev:server` allein lauffähig ist, solange `web/` noch fehlt); `npm test` delegiert an den Server-Workspace. DB-Datei `data/kassensturz.db` (gitignored), Tests laufen gegen `:memory:` mit denselben Migrationen. Verworfen: dynamischer Port (Vertrag mit dem Frontend würde wacklig), Bind auf 0.0.0.0 (kein Grund, Angriffsfläche).
