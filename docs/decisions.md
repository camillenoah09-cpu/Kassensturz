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
