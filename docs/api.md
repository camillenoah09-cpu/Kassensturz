# HTTP-API — Vertrag für den ui-builder (Phase 1)

Base-URL: `http://localhost:3178` (fest, Server bindet auf localhost). Alle Endpoints unter `/api`, alle Bodies/Responses JSON (außer Import-Upload: multipart). CORS ist für `http://localhost:5173` (Vite-Dev-Server) freigeschaltet.

Konventionen (nicht verhandelbar):
- **Beträge sind überall `amount_cents`: Integer in Cent, negativ = Ausgabe.** Formatierung nur in der UI via `Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })` — dazu `amount_cents / 100` erst beim Formatieren.
- **Daten sind ISO-Strings** `"YYYY-MM-DD"`, Monatsfilter als `"YYYY-MM"`. Keine Date-Objekte nötig.
- Fehler kommen immer als `{ error: string }` mit passendem Status (400 Validierung, 404 nicht gefunden, 500 intern).

## Typen

```ts
type AccountType = "giro" | "depot" | "cash";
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

### GET /api/categories
Response `200`: `Category[]` (sortiert nach kind, dann Name; 9 Seed-Kategorien).

### GET /api/import/presets
Response `200`: `ImportPresetInfo[]` — aktuell `sparkasse-camt`, `ing`, `generic`.
**Achtung:** die Bank-Presets sind Annahmen ohne echtes Beispiel-CSV (siehe decisions.md). Bei einem `400` „Kopfzeile nicht gefunden": anderes Preset probieren bzw. anonymisierten Export an den data-engineer geben.

### POST /api/import
Request: `multipart/form-data` mit Feldern:
- `file`: die CSV-Datei (**max. 10 MB**)
- `accountId`: string/number (muss existieren)
- `presetId`: string (aus /api/import/presets)

Response `200`: `ImportSummary`.
Fehlerfälle:
- `400` bei fehlender Datei, unbekanntem Preset oder Konto.
- `400` `{ error: "Kopfzeile nicht gefunden – passt das gewählte Bank-Preset zur Datei?" }` wenn die Preset-Spalten nicht in der Datei gefunden werden (statt eines stillen `imported: 0`).
- `413` `{ error }` bei Uploads über 10 MB.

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
