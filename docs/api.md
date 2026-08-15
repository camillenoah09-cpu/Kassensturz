# HTTP-API — Vertrag für den ui-builder (Phase 1 + 2 + 3)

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

### GET /api/config
Response `200`: `{ defaultLang: "de" | "en" }`

Anzeige-Defaults fürs Frontend, keine Daten, kein DB-Zugriff. Einziger Konsument ist der Sprach-Bootstrap in `web/src/main.tsx` (Phase 7): Er fragt einmal vor dem ersten Rendern, **nur wenn im `localStorage` keine Wahl steht** — eine getroffene Wahl gewinnt immer und kommt ohne Request aus.

`defaultLang` kommt aus der Umgebungsvariablen `KASSENSTURZ_DEFAULT_LANG` (Groß-/Kleinschreibung und umgebende Leerzeichen egal). Nicht gesetzt oder unbekannter Wert → `"de"`; die Route antwortet nie mit einem Fehler, weil ein Konfigurations-Schluckauf den Start der App nicht verhindern darf. Der öffentliche Demo-Deploy setzt `en` (docs/deploy.md), Noahs Mac setzt die Variable nie.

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

## Sparziele (Phase 3)

Grundregeln:
- **Der Server rechnet, die UI zeigt an.** `required_monthly_cents`, `months_remaining`, `progress` usw. kommen fertig aus `GET /api/goals` (Rechenkern: `server/src/lib/goals-math.ts`) — **nicht nachrechnen**. Einzige Ausnahme: das Was-wäre-wenn unten (Slider), dessen Formeln hier wörtlich stehen, damit beide Seiten identisch rechnen.
- **`currentMonth=YYYY-MM` ist bei `GET /api/goals` Pflicht** (`400` wenn er fehlt oder das Format nicht stimmt). Der Server hat keine zeitzonensichere „heute"-Quelle — die UI kennt ihren Monat, der Server nicht (decisions.md 2026-07-16). Alle Restmonats-Felder beziehen sich auf diesen Wert.
- **Monats-, nicht Tages-Granularität:** vom `target_date` zählt nur der Monat (`YYYY-MM`). Ein Ziel ist erst überfällig, wenn sein Zielmonat **echt vor** `currentMonth` liegt.
- Schreib-Endpoints geben die **rohe Zeile** zurück (ohne berechnete Felder) — die hängen an `currentMonth`, den ein POST/PATCH nicht kennt. Nach dem Schreiben `GET /api/goals?currentMonth=…` neu laden.
- **Beträge sind gedeckelt:** `targetCents` und `amountCents` müssen ganzzahlig und `<= 1_000_000_000_000` (10 Mrd. €) sein, sonst `400`. Grund: `Number.isInteger(1e20)` ist `true`, SQLite würde den Wert als `real` ablegen und jede Summe darüber wäre Float-Arithmetik (eiserne Regel 1).

### Das Rest-Fenster — die eine Definition, die zählt (decisions.md 2026-07-17)

`months_remaining` und `required_monthly_cents` hängen an genau dieser Regel:

> **Rest-Fenster** = alle Monate `m` mit **`currentMonth <= m <= Zielmonat`**, für die **noch keine Zuweisung existiert.**
> `months_remaining` = Anzahl dieser Monate (**nie negativ** — es ist eine Anzahl).
> `required_monthly_cents` = `ceil((target_cents − saved_cents) / months_remaining)`.

Das Wichtige daran:
- **Der laufende Monat zählt mit** (inklusiv). „1.200 € bis Juni, jetzt ist Juli" → Juli…Juni = **12** Monate → 100,00 €/Monat. Das ist die Zahl, die Noah von Hand nachrechnet.
- **Ein Monat mit Zuweisung fällt aus dem Fenster** — sein Geld steckt schon in `saved_cents`. Dadurch **springt die Rate nicht**, wenn zugewiesen wird: wer die geforderte Rate zuweist, bekommt beim nächsten Laden dieselbe Rate.
- **Zuweisungen für künftige Monate sind erlaubt und normal** (kein `400`). Liegt der Monat im Fenster, zählt er einmal — in `saved_cents`, und sein Monat verlässt das Fenster.
- **Zuweisungen außerhalb des Fensters** (vergangene Monate oder Monate **nach** dem Zielmonat) zählen in `saved_cents`, **schrumpfen das Fenster aber nicht**.
- `months_remaining === 0` heißt: kein offener Monat mehr — entweder ist der Zielmonat vorbei (`overdue`) oder der Zielmonat ist der laufende und bereits zugewiesen.

```ts
interface Allocation {
  id: number;
  month: string;        // "YYYY-MM"
  amount_cents: number; // Integer > 0 (0 existiert nicht: 0 löscht die Zuweisung)
}

// rohe Zeile — Rückgabe von POST und PATCH
interface Goal {
  id: number;
  name: string;
  target_cents: number;      // Integer > 0
  target_date: string | null; // "YYYY-MM-DD", null = kein Termin
  created_at: string;         // ISO-8601 UTC
}

// berechnete Sicht — Rückgabe von GET /api/goals
interface GoalView extends Goal {
  saved_cents: number;      // SUM(allocations.amount_cents), 0 wenn keine
  remaining_cents: number;  // max(0, target_cents - saved_cents) — NIE negativ
  months_remaining: number | null;  // Größe des Rest-Fensters (siehe oben):
                                    // offene Monate currentMonth..Zielmonat.
                                    // null wenn target_date null; sonst >= 0
                                    // (eine Anzahl, NIE negativ)
  required_monthly_cents: number | null; // null wenn target_date null ODER
                                         // months_remaining === 0; 0 wenn erreicht
  overdue: boolean;         // Zielmonat echt vor currentMonth UND remaining > 0
  progress: number;         // Verhältniszahl saved/target, kein Geld. Kann > 1
                            // sein (übersparte Ziele) — Balken clampt die UI
  allocations: Allocation[]; // absteigend nach month
}
```

**Vorzeichen-Ausnahme, bewusst:** anders als bei `/api/summary/*` (wo Ausgaben negativ sind) sind `target_cents`, `saved_cents`, `remaining_cents` und `required_monthly_cents` **positive** Beträge. Ein Sparziel ist keine Buchung — „1.200 € Ziel" ist ein Betrag, keine Bewegung.

### GET /api/goals?currentMonth=YYYY-MM
Response `200`: `GoalView[]` (aufsteigend nach id). Keine Ziele → `[]`.
`400` bei fehlendem/ungültigem `currentMonth`.

### POST /api/goals
Request: `{ name: string; targetCents: number; targetDate?: string | null }`
Response `201`: `Goal` (`name` getrimmt).
`400` bei: leerem Namen, `targetCents` nicht ganzzahlig, `<= 0` oder `> 1_000_000_000_000` (10 Mrd. €), `targetDate` kein ISO `YYYY-MM-DD` bzw. kalendarisch unmöglich (`2027-02-31`, `2027-02-29` → 400; `2028-02-29` ist ok).

### PATCH /api/goals/:id
Request: `{ name?: string; targetCents?: number; targetDate?: string | null }` — Teilupdate, nur übergebene Felder ändern sich. `targetDate: null` **löscht** das Zieldatum (Feld weglassen = unverändert).
Response `200`: aktualisiertes `Goal`. `404` unbekanntes Ziel, `400` bei denselben Regeln wie POST oder wenn kein einziges Feld übergeben wurde.

### DELETE /api/goals/:id
Response `200`: `{ deleted: true }` — löscht das Ziel **samt aller Zuweisungen** (ON DELETE CASCADE). `404` unbekanntes Ziel.

### PUT /api/goals/:id/allocations/:month
Request: `{ amountCents: number }` — Upsert: pro Ziel und Monat existiert genau eine Zuweisung, ein zweites PUT **überschreibt** (idempotent, keine Zweitzeile).
Response `200`: `{ allocation: Allocation | null }`.
- **`amountCents: 0` löscht die Zuweisung** und liefert `{ allocation: null }` (auch wenn keine existierte — kein Fehler). „Keine Zuweisung" hat genau eine Darstellung: keine Zeile.
- **`:month` darf in der Zukunft liegen** — das ist ein normaler Vorgang (Geld für Januar vormerken), kein Fehler. Wirkung aufs Fenster: siehe Rest-Fenster oben.
- `400` bei negativem, nicht ganzzahligem oder zu großem (`> 1_000_000_000_000`) `amountCents`, `400` bei `month` ≠ `YYYY-MM`, `404` unbekanntes Ziel.

### DELETE /api/goals/:id/allocations/:month
Response `200`: `{ deleted: true }`. `404` wenn es für den Monat keine Zuweisung gibt, `400` bei `month` ≠ `YYYY-MM`.
(Äquivalent zu `PUT` mit `amountCents: 0`, aber mit `404` statt No-op — nimm PUT für „Feld geleert", DELETE für einen expliziten Lösch-Button.)

### Formeln — Was-wäre-wenn (die einzige Rechnung, die clientseitig laufen darf)

Der Slider „Rate ändern → neues Zieldatum live" darf nicht pro Pixel einen Request feuern. Deshalb hier die Formeln aus `server/src/lib/goals-math.ts` wörtlich — **identisch implementieren, sonst springt die Anzeige beim nächsten Reload**:

```ts
// Reine Integer-Mathematik auf dem Monatsindex, keine Date-Objekte:
monthIndex(ym) = Number(ym.slice(0,4)) * 12 + (Number(ym.slice(5,7)) - 1)
monthDiff(from, to) = monthIndex(to) - monthIndex(from)   // vorzeichenbehaftet

// Anzahl der Zahlungen bis zum Ziel bei gewählter Rate (der Slider-Fall).
// Das Was-wäre-wenn ignoriert künftige Zuweisungen BEWUSST — es beantwortet
// "ab jetzt diese Rate, wann bin ich fertig?" (Server und Client identisch):
monthsNeeded(target, saved, monthly) =
  target - saved <= 0 -> 0                   // Vorrang vor rate <= 0!
  monthly <= 0        -> null                // erreicht das Ziel nie -> UI zeigt "—"
  sonst               -> Math.floor(((target - saved) + monthly - 1) / monthly) // ceil

// Voraussichtlicher Zielmonat — INKLUSIVE Semantik.
// currentMonthAllocated leitet die UI aus allocations[] ab (kein API-Feld):
//   currentMonthAllocated = allocations.some(a => a.month === currentMonth)
projectedTargetMonth(currentMonth, N, currentMonthAllocated) =
  N === null -> null
  N === 0    -> currentMonth                          // schon erreicht
  currentMonthAllocated -> shiftMonth(currentMonth, N)      // Zahlungen ab Folgemonat
  sonst                 -> shiftMonth(currentMonth, N - 1)  // erste Zahlung DIESEN Monat

// Nur zur Referenz — die UI ruft das NICHT auf, der Wert kommt als
// required_monthly_cents vom Server (months = months_remaining):
requiredMonthlyCents(target, saved, months) =
  months <= 0         -> null                // Vorrang vor dem erreichten Fall!
  target - saved <= 0 -> 0
  sonst               -> Math.floor(((target - saved) + months - 1) / months)  // ceil
```

Wichtig dabei:
- **`ceil` niemals als `Math.ceil(a / b)`** auf einem Float-Quotienten, sondern als `Math.floor((a + b - 1) / b)` auf Integern. Sonst fehlt am Ende ein Cent (`ceil(100/3)` muss `34` sein, nicht `33`).
- **Rundung immer auf**, nie ab: eine abgeschnittene Rate verfehlt das Ziel um bis zu (Monate − 1) Cent.
- **`N` ist eine Anzahl Zahlungen, kein Monatsabstand** — deshalb `N − 1`, wenn der laufende Monat noch offen ist: die erste Zahlung passiert dann in `currentMonth` selbst (`N = 1` → fertig diesen Monat).
- Rate und Was-wäre-wenn sind konsistent: die vom Server gelieferte `required_monthly_cents` ergibt im Slider wieder exakt den Zielmonat (Server-Test „round-trip").
- Alles bleibt Integer-Cent; `/ 100` passiert erst im `Intl.NumberFormat`.

### Rendering-Hinweise

- **`months_remaining === 0 && remaining_cents > 0`** → `required_monthly_cents` ist `null`. Es gibt keine Monatsrate mehr, weil kein offener Monat übrig ist. **Statt einer Rate den `remaining_cents` zeigen** („noch X € offen"), bei `overdue: true` zusätzlich als überfällig markieren. Nie „—" allein: der Restbetrag ist die einzige Zahl, die hier noch etwas aussagt.
- `months_remaining === null` (kein `target_date`) → weder Rate noch Restmonate anzeigen; `progress` und `remaining_cents` funktionieren trotzdem.
- `progress` kann `> 1` sein (übersparte Ziele) — Fortschrittsbalken clampen, den Prozentwert ruhig ehrlich zeigen.

## KI-Agent (Phase 5)

Vier Endpoints. Genau einer davon kostet Abo-Kontingent (`POST /api/agent/reports`) — die anderen drei sind lesend und gratis. Das ist Absicht: die Vorschau muss man ansehen können, ohne dafür zu bezahlen.

**Beträge** folgen wieder der Aggregations-Konvention: vorzeichenbehaftete Integer-Cent, negativ = Ausgabe. Ausnahme sind `monthly_cents` und `suggested_monthly_cents` — Raten sind Beträge, keine Bewegungen, und deshalb positiv (dieselbe Ausnahme wie bei den Sparzielen).

### GET /api/agent/context?month=YYYY-MM

Die **Privacy-Vorschau**: exakt die Nutzlast, die bei einer Analyse gesendet würde. Kein Modellaufruf.

Enthält: `totals`, `categories`, `trend` (6 Monate), `unnamed_outflow`, `top_counterparties` (max. 15, nur Abflüsse), `recurring` (Empfänger in ≥ 3 der letzten 6 Monate), `goals`.

**`unnamed_outflow`** fasst die Buchungen zusammen, bei denen die Bank kein Empfängerfeld gefüllt hat — bei Noahs Kreditkarte sind das 75 von 106 Juli-Buchungen. Sie stehen bewusst **nicht** in `top_counterparties` und **nicht** in `recurring`: unter einem Sammelnamen führten sie die Empfängerliste an und qualifizierten sich als wiederkehrender Vertrag über ~379 €/Monat — ein Händler, den es nicht gibt, der die echten aus der Liste verdrängt. Das Geld zählt weiter in den Summen, nur der Name fehlt.

**Achtung beim Lesen:** Empfänger-Zahlen (`top_counterparties`, `recurring`, `unnamed_outflow`) zählen *alle* Abflüsse inklusive Umbuchungen, `expense_cents` nur echte Ausgaben. Die beiden ergänzen sich nicht zur selben Summe — der Prompt weist das Modell ausdrücklich darauf hin. Enthält **nicht**: Verwendungszwecke, IBANs, Kontonamen, Buchungstage, Transaktions-IDs — Begründung in decisions.md 2026-08-10.

Empfängernamen sind vor der Gruppierung redigiert (IBANs, Ziffernfolgen ≥ 6). Das ist nicht nur Kosmetik: zwei Rohschreibweisen mit unterschiedlicher Kundennummer werden dadurch **ein** wiederkehrender Eintrag statt zweier Einmalzahlungen.

`400` bei fehlendem oder unpassendem `month`.

### GET /api/agent/reports?currentMonth=YYYY-MM

Die zwischengespeicherten Berichte dieses Monats. Löst nie eine Erzeugung aus.

Jeder Eintrag: `{ id, kind, subject, context_month, model, cost_usd_micros, created_at, goal_name, body }`. `body` ist bei `kind: 'month'` ein Monatsbericht, bei `kind: 'goal'` ein Sparplan (Felder siehe unten).

Berichte zu gelöschten Sparzielen werden **herausgefiltert**, nicht gelöscht — die Zeile bleibt in der DB (kein FK, siehe schema.md), taucht aber nicht mehr auf.

`cost_usd_micros` sind Millionstel USD und eine **Schätzung der Äquivalenzkosten**, keine Rechnung: der Agent läuft über Noahs Abo. Die UI muss das so benennen.

### GET /api/agent/reports/:id/context

Was für diesen Bericht **tatsächlich** gesendet wurde. Die Vorschau zeigt die Zukunft, dieser Endpoint die Vergangenheit — zusammen machen sie die Privacy-Zusage prüfbar statt glaubwürdig.

`404`, wenn es den Bericht nicht gibt.

### POST /api/agent/reports

Body: `{ kind: 'month', currentMonth }` oder `{ kind: 'goal', goalId, currentMonth }`.

`subject` wird **serverseitig abgeleitet**, nie vom Client übernommen: ein Monatsbericht, dessen `subject` nicht zu seinem `context_month` passt, wäre still falsch.

Antwort `201` mit demselben Objekt wie in der Liste. Wiederholtes Erzeugen ist ein **Upsert** auf `(kind, subject, context_month)` — kein zweiter Eintrag, sondern ein ersetzter.

Statuscodes, und warum sie sich unterscheiden:

| Code | Wann | Was die UI tun soll |
|---|---|---|
| `400` | ungültiges `kind`/`currentMonth`, oder **Monat ohne Buchungen** | Meldung zeigen; im leeren Monat gibt es nichts zu analysieren, und ein Aufruf dafür wäre verbranntes Kontingent |
| `404` | `goalId` existiert nicht | Liste neu laden |
| `502` | Das Modell hat off-contract geantwortet | „Neu erzeugen" anbieten. Es wurde **nichts** gespeichert |
| `503` | Anmeldung abgelaufen **oder** Agent nicht erreichbar | Die Fehlermeldung ist handlungsanweisend (`claude` starten, neu anmelden) — wörtlich anzeigen |
| `504` | Zeitüberschreitung (120 s) | „Neu erzeugen" anbieten |

Ein abgelaufener Login als `500` wäre die schlechteste Variante: Noah würde Logs lesen, statt sich anzumelden.

### GET /api/agent/status

`{ model }` — welches Modell die UI benennen soll, ohne einen Aufruf zu machen.

### Berichts-Felder

**Monatsbericht** (`kind: 'month'`): `headline`, `findings[] { title, detail, amount_cents|null, category|null }`, `watch[] { title, detail }`, `suggestions[] { title, detail, monthly_cents|null }`.

**Sparplan** (`kind: 'goal'`): `headline`, `assessment`, `feasible`, `suggested_monthly_cents|null`, `sources[] { category, monthly_cents, rationale }`, `tips[] { title, detail }`, `risks[]`.

`null` heißt „hier passt keine Zahl", nie `0`. Jede Zahl ist vor dem Speichern gegen `Number.isSafeInteger` geprüft — ein Modell, das `1e20` antwortet, bekommt `502` und schreibt nichts (sonst würde SQLite die Spalte als `real` führen und jede spätere Summe wäre Float-Arithmetik).

**Der Agent schreibt nie in die Finanzdaten.** Vorschläge sind Text; angelegt wird über die bestehenden Sparziel-Endpoints, per Klick.
