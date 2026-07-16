# HTTP-API — Vertrag für den ui-builder (Phase 1 + 2)

Base-URL: `http://localhost:3178` (fest, Server bindet auf localhost). Alle Endpoints unter `/api`, alle Bodies/Responses JSON (außer Import-Upload: multipart). CORS ist für `http://localhost:5173` (Vite-Dev-Server) freigeschaltet.

Konventionen (nicht verhandelbar):
- **Beträge sind überall `amount_cents`: Integer in Cent, negativ = Ausgabe.** Formatierung nur in der UI via `Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })` — dazu `amount_cents / 100` erst beim Formatieren.
- **Daten sind ISO-Strings** `"YYYY-MM-DD"`, Monatsfilter als `"YYYY-MM"`. Keine Date-Objekte nötig.
- Fehler kommen immer als `{ error: string }` mit passendem Status (400 Validierung, 404 nicht gefunden, 500 intern).

## Typen

```ts
// 'credit' seit Migration 003 (Phase 2b). UI-Label-Empfehlung: „Kreditkarte".
type AccountType = "giro" | "depot" | "cash" | "credit";
type CategoryKind = "income" | "expense" | "transfer"; // transfer zählt weder als Einnahme noch Ausgabe!
type RuleField = "counterparty" | "purpose" | "both";

interface Account {
  id: number;
  name: string;
  type: AccountType;
  iban: string | null;
}

interface Category {
  id: number;
  name: string;
  parent_id: number | null;
  kind: CategoryKind;
}

interface Transaction {
  id: number;
  account_id: number;
  booking_date: string;        // "YYYY-MM-DD"
  value_date: string | null;   // "YYYY-MM-DD"
  amount_cents: number;        // Integer, negativ = Ausgabe
  currency: string;            // "EUR"
  counterparty: string | null;
  purpose: string | null;
  category_id: number | null;  // null = unkategorisiert
  category_name: string | null;
  source_file: string | null;
  created_at: string;          // ISO-8601 UTC
}

interface Rule {
  id: number;
  priority: number;            // höher = zuerst geprüft
  field: RuleField;
  pattern: string;             // Substring case-insensitive; "/…/" = Regex
  category_id: number;
  category_name: string;
  active: number;              // 1 | 0
}

interface ImportPresetInfo { id: string; label: string; }

interface ImportSummary {
  imported: number;        // neu eingefügte Zeilen
  duplicates: number;      // per import_hash übersprungen — Duplikate ZWISCHEN Importen
                           // (Re-Import derselben Datei ist idempotent). Exakte Duplikate
                           // INNERHALB einer Datei sind echte Buchungen und zählen in imported
                           // (Occurrence-Zähler, Spec in docs/schema.md). Dedup gilt pro Konto.
  errors: Array<{ line: number; message: string }>; // kaputte Zeilen, 1-basierte Zeilennummer
  autoCategorized: number; // von imported: per Regel kategorisiert
  uncategorized: number;   // von imported: ohne Kategorie (= imported - autoCategorized)
}

interface ApiError { error: string; }
```

## Endpoints

### GET /api/health
Response `200`: `{ ok: true }`

### GET /api/accounts
Response `200`: `Account[]` (aufsteigend nach id; Seed enthält „Girokonto").

### POST /api/accounts
Request: `{ name: string; type: AccountType; iban?: string }`
Response `201`: `Account` — `400` bei leerem Namen oder ungültigem type.
`type` akzeptiert seit Migration 003 auch `"credit"` (Kreditkarte als eigenes Konto, Phase 2b). UI-Label-Empfehlung für die Typ-Auswahl: „Kreditkarte".

### GET /api/categories
Response `200`: `Category[]` (sortiert nach kind, dann Name; 9 Seed-Kategorien).

### POST /api/categories
Request: `{ name: string; kind: CategoryKind; parentId?: number | null }` — für Noahs eigene Kategorien, v. a. weitere transfer-Kategorien wie „Kreditkarte (Aufladung)".
Response `201`: `Category` (gleiche Shape wie die GET /api/categories-Einträge; `name` wird getrimmt gespeichert).
Fehlerfälle:
- `400` bei leerem Namen (nach Trim), `kind` außerhalb `'income' | 'expense' | 'transfer'`, oder gesetzter `parentId`, die keine ganze Zahl ist bzw. nicht existiert.
- `409` `{ error: "Kategorie existiert bereits" }` bei Namens-Duplikat (`categories.name` ist UNIQUE; Vergleich nach Trim, case-sensitiv wie die DB).

### GET /api/import/presets
Response `200`: `ImportPresetInfo[]` — aktuell `sparkasse-camt`, `ing`, `vr-bank`, `generic`.
`vr-bank` („VR-Bank / Volksbank (Umsatz-Export)") ist gegen die **echte Kopfzeile** von Noahs Kreditkarten-Export verifiziert (2026-07-16) und akzeptiert Semikolon- **und** Tab-getrennte Dateien (Tab = Copy aus Excel; der Header-Scan wählt automatisch den passenden Delimiter-Kandidaten).
**Achtung:** die Presets `sparkasse-camt` und `ing` bleiben Annahmen ohne echtes Beispiel-CSV (siehe decisions.md). Bei einem `400` „Kopfzeile nicht gefunden": anderes Preset probieren bzw. anonymisierten Export an den data-engineer geben.

### POST /api/import
Request: `multipart/form-data` mit Feldern:
- `file`: die CSV-Datei (**max. 10 MB**)
- `accountId`: string/number (muss existieren)
- `presetId`: string (aus /api/import/presets)

Response `200`: `ImportSummary`.
Fehlerfälle:
- `400` bei fehlender Datei, unbekanntem Preset oder Konto.
- `400` `{ error: "Kopfzeile nicht gefunden – passt das gewählte Bank-Preset zur Datei?" }` wenn die Preset-Spalten nicht in der Datei gefunden werden (statt eines stillen `imported: 0`).
- `400` `{ error: "Kopfzeile passt nur teilweise zum Preset \"…\" — Spalte \"…\" fehlt. …" }` wenn Buchungstag+Betrag matchen, aber eine weitere im Preset gemappte Spalte fehlt (falsches Preset gewählt). Die Meldung nennt Presets, deren Mapping vollständig zur Kopfzeile passt. Früher wurde in diesem Fall still mit leerer Gegenpartei importiert — das ist bewusst abgeschafft (Dedup-Hash und Regeln wären kaputt).
- `413` `{ error }` bei Uploads über 10 MB.

Encoding-Erkennung: UTF-8 (mit/ohne BOM), UTF-16LE/BE mit BOM (Excel-„Unicode Text"-Kopien) und ISO-8859-1-Fallback.

Re-Upload derselben Datei: `imported: 0`, alles in `duplicates` (idempotent, getestet). Exakt doppelte Zeilen **innerhalb** einer Datei (z. B. zweimal derselbe Kartenkauf am selben Tag) sind echte Buchungen und werden beide importiert.

### GET /api/transactions
Query-Parameter (alle optional, kombinierbar):
- `month=YYYY-MM` — String-Vergleich auf den Monat (`400` bei falschem Format)
- `categoryId=<number>` — nur diese Kategorie
- `uncategorized=true` — nur Transaktionen ohne Kategorie (überstimmt categoryId)

Response `200`: `Transaction[]`, absteigend nach `booking_date` (dann id), inkl. `category_name`.

### PATCH /api/transactions/:id
Request: `{ categoryId: number | null }` — null entfernt die Kategorie.
Response `200`: aktualisierte `Transaction` — `404` unbekannte Transaktion, `400` unbekannte Kategorie.

### GET /api/rules
Response `200`: `Rule[]` (priority absteigend, inkl. `category_name`).

### POST /api/rules
Request: `{ field: RuleField; pattern: string; categoryId: number; priority?: number }` (priority default 0)
Response `201`: `{ rule: Rule; applied: number }` — die Regel wird **sofort** auf alle unkategorisierten Transaktionen angewendet (INSERT + Anwendung laufen atomar in einer Transaktion); `applied` = Anzahl dabei kategorisierter Transaktionen. `400` bei ungültigem field/pattern/categoryId — inklusive syntaktisch ungültiger Regex, wenn `pattern` als `/…/` markiert ist.

Regel-Semantik (für die UI-Erklärung): Regeln laufen nach `priority` absteigend, erster Treffer gewinnt. `pattern` matcht als Substring case-insensitive auf counterparty/purpose/beides; in `/…/` eingeschlossen wird es als Regex (case-insensitive) interpretiert. Ungültige Regex werden bereits bei der Erstellung mit `400` abgelehnt; sollte dennoch eine in der DB landen, crasht sie nicht — die Engine überspringt sie (Defense in depth).

## Aggregation (Phase 2 — Dashboard)

Konventionen für alle vier `/api/summary/*`-Endpoints (Begründung: decisions.md 2026-07-16):

- **Vorzeichen: Summen behalten die Transaktions-Vorzeichen.** `expense_cents` ist eine **negative** Zahl (z. B. `-125100`), `income_cents` positiv. Die UI zeigt Beträge an (`Math.abs` + Vorzeichen/Farbe ist UI-Sache), die API rechnet nichts um.
- `saldo_cents = income_cents + expense_cents`. **`transfer` zählt weder in income noch expense noch saldo** (decisions.md 2026-07-14), wird aber separat ausgewiesen. **Unkategorisierte Buchungen stecken in keiner der drei Summen** — sie stehen ausschließlich in `uncategorized_cents`/`uncategorized_count` bzw. im `byCategory`-Eintrag mit `categoryId: null`.
- `savings_rate` ist eine **Verhältniszahl, kein Geldbetrag**: `saldo_cents / income_cents` als JS-Number (z. B. `0.583`). Bei `income_cents <= 0` ist sie `null` — die UI zeigt dann „—". Anzeige-Rundung (z. B. auf eine Nachkommastelle in %) ist UI-Sache.
- `accountId` (überall optional): filtert auf ein Konto; fehlt er, zählen alle Konten. Nicht-numerisch → `400`. Ein unbekanntes (aber numerisches) Konto liefert leere Nullwert-Ergebnisse, kein `404` (konsistent zu den Filtern von GET /api/transactions).
- Monatszuordnung über `booking_date` (reiner String-Vergleich auf `YYYY-MM`), keine Zeitzonen-Mathematik.

```ts
interface MonthTotals {
  month: string;          // "YYYY-MM"
  income_cents: number;   // >= 0 (Summe kind='income')
  expense_cents: number;  // <= 0 (Summe kind='expense', NEGATIV)
  saldo_cents: number;    // income_cents + expense_cents
}

interface CategorySum {
  categoryId: number | null; // null = Unkategorisiert
  name: string;              // bei null: "Unkategorisiert"
  kind: CategoryKind | null; // null nur beim Unkategorisiert-Eintrag
  sumCents: number;          // vorzeichenbehaftet
  count: number;
}

interface MonthSummary {
  month: string;                // "YYYY-MM"
  income_cents: number;
  expense_cents: number;        // negativ
  transfer_cents: number;       // separat, zählt NICHT in saldo
  uncategorized_cents: number;  // separat, zählt in KEINER der drei Summen
  uncategorized_count: number;
  saldo_cents: number;          // income + expense
  savings_rate: number | null;  // Verhältniszahl; null bei income <= 0
  byCategory: CategorySum[];    // absteigend nach |sumCents|; nur Kategorien mit
                                // Buchungen im Monat; Unkategorisiert als Eintrag
                                // mit categoryId null (nur wenn vorhanden)
}

interface CategorySeries {
  categoryId: number;
  name: string;
  kind: CategoryKind;
  months: Array<{ month: string; sumCents: number }>; // lückenlos from..to, Lücken = 0
}

interface YearSummary {
  year: string;                 // "YYYY"
  months: MonthTotals[];        // genau 12 Einträge (Jan–Dez), fehlende Monate = 0
  income_cents: number;         // Jahres-Totale
  expense_cents: number;        // negativ
  saldo_cents: number;
  savings_rate: number | null;
}
```

### GET /api/summary/month?month=YYYY-MM&accountId?
Kern des Dashboards. Response `200`: `MonthSummary`.
Leerer Monat: alle Summen `0`, `savings_rate: null`, `byCategory: []`.
`400` bei fehlendem/ungültigem `month` (Format `YYYY-MM`).

### GET /api/summary/months?from=YYYY-MM&to=YYYY-MM&accountId?
Für den Monatsvergleich (Balken). Response `200`: `MonthTotals[]` — ein Eintrag pro Monat im **inklusiven** Bereich `[from, to]`, aufsteigend, Monate ohne Buchungen mit Nullwerten aufgefüllt.
`400` bei: ungültigem `from`/`to`, `from > to`, Bereich länger als **36 Monate** (genau 36 ist ok).

### GET /api/summary/categories?from=YYYY-MM&to=YYYY-MM&kind?=expense&accountId?
Für Kategorie-Trends (Linien). Response `200`: `CategorySeries[]` — eine Serie pro Kategorie der gewählten `kind` mit mindestens einer Buchung im Bereich, absteigend nach Summe der |Monatssummen|; `months` lückenlos wie oben. `kind` default `expense`; `income`/`transfer` wählbar.
Unkategorisierte Buchungen tauchen hier **nicht** auf (sie haben keine `kind`) — dafür gibt es `uncategorized_*` im Month-Summary.
`400` bei ungültigem Bereich (wie /months) oder unbekannter `kind`.

### GET /api/summary/year?year=YYYY&accountId?
Jahresübersicht. Response `200`: `YearSummary` — `months` hat immer genau 12 Einträge, Totale und `savings_rate` über das ganze Jahr.
`400` bei fehlendem/ungültigem `year` (Format `YYYY`).
