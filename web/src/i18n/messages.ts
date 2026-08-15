/**
 * UI message catalog. German stays the source of truth (it is the language the
 * app was designed in); English is the portfolio translation added in phase 7.
 *
 * Shape, and why: plain strings for fixed text, FUNCTIONS for anything with a
 * placeholder. No template mini-language, no runtime key lookup — `Messages` is
 * derived from the German catalog, so a missing key, a typo, or an English
 * function with the wrong parameters is a compile error rather than a blank
 * spot a recruiter would find first.
 *
 * Money and month values are never interpolated as raw numbers here: callers
 * pass already-formatted strings (lib/format.ts, lib/month.ts), so the
 * integer-cent rule holds on this side of the app too.
 */

export type Lang = "de" | "en";

export const LANGS: readonly Lang[] = ["de", "en"] as const;

export function isLang(value: unknown): value is Lang {
  return value === "de" || value === "en";
}

const de = {
  nav: {
    dashboard: "Dashboard",
    goals: "Sparziele",
    agent: "Analyse",
    transactions: "Transaktionen",
    uncategorized: "Unkategorisiert",
    import: "Import",
    // Reads as "Switch to English" — the label of the target language, not the
    // current one, so the button says what it will do.
    switchLanguage: "Auf Englisch umschalten",
  },

  common: {
    unknownError: "Unbekannter Fehler",
    loadError: (message: string) => `Fehler beim Laden: ${message}`,
    error: (message: string) => `Fehler: ${message}`,
    cancel: "Abbrechen",
    saving: "Speichere …",
    creating: "Lege an …",
    name: "Name",
    date: "Datum",
    counterparty: "Gegenpartei",
    purpose: "Verwendungszweck",
    amount: "Betrag",
    category: "Kategorie",
    month: "Monat",
    prevMonth: "Vorheriger Monat",
    nextMonth: "Nächster Monat",
    prevYear: "Vorheriges Jahr",
    nextYear: "Nächstes Jahr",
    euroHint: "(Euro)",
    optional: "(optional)",
  },

  categoryKind: {
    income: "Einnahme",
    expense: "Ausgabe",
    transfer: "Umbuchung",
  },

  accountType: {
    giro: "Girokonto",
    depot: "Depot",
    cash: "Bargeld",
    credit: "Kreditkarte",
  },

  ruleField: {
    counterparty: "Gegenpartei",
    purpose: "Verwendungszweck",
    both: "Beides",
  },

  dashboard: {
    loading: "Lade Monatsübersicht …",
    loadingYear: "Lade Jahresübersicht …",
    yearMode: "Jahr",
    monthMode: "Monatsansicht",
    income: "Einnahmen",
    expenses: "Ausgaben",
    saldo: "Saldo",
    savingsRate: "Sparquote",
    transfers: (amount: string) => `Umbuchungen: ${amount}`,
    categoriesIn: (month: string) => `Kategorien im ${month}`,
    monthComparison: "Monatsvergleich",
    expenseTrends: (top: number, months: number) =>
      `Ausgaben-Trends (Top ${top}, ${months} Monate)`,
    uncategorizedWarning: (count: number, amount: string) =>
      count === 1
        ? `1 Buchung (${amount}) unkategorisiert — Zahlen unvollständig`
        : `${count} Buchungen (${amount}) unkategorisiert — Zahlen unvollständig`,
    groupExpense: "Ausgaben",
    groupIncome: "Einnahmen",
    groupTransfer: "Umbuchungen",
    groupUncategorized: "Unkategorisiert",
    noBookings: "Keine Buchungen in diesem Monat — am Monatsersten ist das normal.",
    bookingCount: (count: number) =>
      count === 1 ? "1 Buchung" : `${count} Buchungen`,
    noRange: "Keine Buchungen im Zeitraum — kein Vergleich möglich.",
    noTrend: "Keine kategorisierten Ausgaben im Zeitraum — noch kein Trend.",
    yearTotal: (year: string) => `Gesamt ${year}`,
  },

  transactions: {
    title: "Transaktionen",
    allMonths: "Alle Monate",
    allLabel: "Alle",
    singleMonth: "Nur einen Monat zeigen",
    loading: "Lade Buchungen …",
    categoryChangeFailed: (message: string) =>
      `Kategorie konnte nicht geändert werden: ${message}`,
    emptyAll: "Noch keine Transaktionen — importiere einen CSV-Export unter Import.",
    emptyMonth: (month: string) =>
      `Keine Buchungen im ${month}. Am Monatsersten ist das normal — oder es fehlt noch ein Import.`,
    changeCategory: "Kategorie ändern",
    noCategory: "— keine —",
    choose: "Wählen …",
  },

  uncategorized: {
    title: "Unkategorisiert",
    titleWithCount: (count: number) => `Unkategorisiert (${count})`,
    loading: "Lade unkategorisierte Buchungen …",
    newCategory: "Neue Kategorie",
    assignCategory: "Kategorie zuweisen",
    createRule: "Regel anlegen",
    ruleApplied: (count: number) =>
      count === 1
        ? "Regel angewendet auf 1 Buchung."
        : `Regel angewendet auf ${count} Buchungen.`,
    categoryCreated: (name: string) => `Kategorie „${name}“ angelegt.`,
    empty:
      "Alles kategorisiert — die Queue ist leer. Neue Buchungen landen hier nach dem nächsten Import, falls keine Regel greift.",
    categoryNamePlaceholder: "z. B. Kreditkarte (Aufladung)",
    kind: "Art",
    createCategory: "Kategorie anlegen",
    field: "Feld",
    pattern: "Muster",
    regexHint: "(/…/ für Regex)",
  },

  goals: {
    title: "Sparziele",
    newGoal: "Neues Ziel",
    loading: "Lade Sparziele …",
    empty: "Noch kein Sparziel — leg dein erstes an.",
    surplus: (month: string) => `Überschuss ${month}:`,
    surplusHint: "— so viel steht diesen Monat zum Zuweisen bereit.",
    createGoal: "Ziel anlegen",
    saveChanges: "Änderungen speichern",
    namePlaceholder: "z. B. Notgroschen",
    targetAmount: "Zielbetrag",
    targetDate: "Zieldatum",
    amountPlaceholder: "1.200,00",
    errNameMissing: "Name fehlt.",
    errAmountUnreadable:
      "Zielbetrag nicht lesbar — z. B. „1.200“, „1200,50“ oder „1200.50“.",
    errAmountNotPositive: "Zielbetrag muss größer als 0,00 € sein.",
    overdue: "überfällig",
    goalTarget: "Ziel:",
    noTargetDate: " · kein Zieldatum",
    targetDateIs: (month: string) => ` · Zieldatum: ${month}`,
    confirmDelete: "Ziel samt allen Zuweisungen löschen?",
    deleting: "Lösche …",
    confirmDeleteButton: "Wirklich löschen?",
    edit: "Bearbeiten",
    delete: "Löschen",
    requiredRate: "Nötige Rate",
    stillMissing: "Es fehlen noch",
    perMonth: "/ Monat",
    noDateNoRate: "kein Zieldatum gesetzt — ohne Termin gibt es keine Rate",
    noOpenMonth: (month: string) =>
      `kein offener Monat mehr bis ${month} — keine Rate berechenbar`,
    reached: "Ziel erreicht — nichts mehr nötig",
    alreadyReached: "Ziel bereits erreicht — nichts mehr nötig",
    openMonths: (count: number, month: string | null) => {
      const base = count === 1 ? "noch 1 offener Monat" : `noch ${count} offene Monate`;
      return month === null ? base : `${base} bis ${month}`;
    },
    progressOf: "von",
    progressStill: "· noch",
    whatIf: "Rate ändern",
    whatIfPlaceholder: "150,00",
    whatIfPrompt: "Rate eintragen, um den Zielmonat zu sehen.",
    whatIfUnreadable: "Betrag nicht lesbar — z. B. „150“ oder „150,00“.",
    whatIfZero: "Mit 0,00 € pro Monat wird das Ziel nie erreicht.",
    whatIfDone: "Ziel ist bereits erreicht.",
    whatIfNever: "Mit dieser Rate wird das Ziel nie erreicht.",
    whatIfResult: (rate: string, month: string, months: number) =>
      `Mit ${rate} / Monat: Ziel erreicht im ${month} (${
        months === 1 ? "1 Monat" : `${months} Monate`
      }).`,
    allocate: "Diesen Monat zuweisen",
    allocatePlaceholder: "0 = entfernen",
    allocateButton: "Zuweisen",
    allocErrUnreadable: "Betrag nicht lesbar — z. B. „100“ oder „100,50“.",
    allocErrNegative: "Negative Zuweisungen gibt es nicht.",
    allocNone: "Noch nichts zugewiesen. „0“ entfernt eine Zuweisung wieder.",
    allocCurrent: "Aktuell zugewiesen:",
    allocOverwrite: "— Eingabe überschreibt, „0“ entfernt.",
  },

  import: {
    title: "Import",
    csvTitle: "CSV-Import",
    loading: "Lade Konten und Presets …",
    noAccount:
      "Kein Konto vorhanden — lege zuerst ein Konto an, dann kann importiert werden.",
    noPreset:
      "Kein Import-Preset vorhanden — ohne Preset kann keine CSV-Datei gelesen werden. Bitte Server-Konfiguration prüfen.",
    account: "Konto",
    newAccount: "Neues Konto",
    preset: "Preset",
    csvFile: "CSV-Datei",
    submit: "Importieren",
    submitting: "Importiere …",
    failed: (message: string) => `Import fehlgeschlagen: ${message}`,
    summary: "Zusammenfassung",
    imported: "Importiert",
    duplicates: "Duplikate übersprungen",
    autoCategorized: "Automatisch kategorisiert",
    uncategorized: "Unkategorisiert",
    errorRows: "Fehlerhafte Zeilen",
    errorLine: (line: number, message: string) => `Zeile ${line}: ${message}`,
    presetHint:
      "Hinweis: Die Presets Sparkasse und ING basieren auf unverifizierten Annahmen — bei „Kopfzeile nicht gefunden“ bitte anonymisierte Beispielzeilen liefern. VR-Bank ist gegen einen echten Export verifiziert.",
    accountNamePlaceholder: "z. B. Kreditkarte VR-Bank",
    accountKind: "Typ",
    iban: "IBAN (optional)",
    createAccount: "Konto anlegen",
  },

  agent: {
    loading: "Lade …",
    payloadIntro:
      "Gesendet werden Summen, Kategorien, Empfängernamen und Sparziel-Zahlen —",
    payloadNever: "keine Verwendungszwecke, IBANs oder Kontonamen",
    payloadModel: (model: string) => ` Modell: ${model}, über dein Claude-Abo.`,
    // Singular/plural per figure: a demo with exactly one savings goal used to
    // read "1 Sparziele", which is the kind of detail a reader trusts less for.
    payloadCounts: (c: {
      months: number;
      categories: number;
      counterparties: number;
      recurring: number;
      goals: number;
    }) =>
      [
        `${c.months} ${c.months === 1 ? "Monatssumme" : "Monatssummen"}`,
        `${c.categories} ${c.categories === 1 ? "Kategorie" : "Kategorien"}`,
        `${c.counterparties} ${c.counterparties === 1 ? "Empfänger" : "Empfänger"}`,
        `${c.recurring} ${
          c.recurring === 1 ? "wiederkehrende Zahlung" : "wiederkehrende Zahlungen"
        }`,
        `${c.goals} ${c.goals === 1 ? "Sparziel" : "Sparziele"}`,
      ].join(" · "),
    unnamedOutflow: (count: number, amount: string) =>
      `Dazu ${count} Buchungen ohne Empfängerfeld (${amount}) — die Bank liefert dort keinen Namen. Sie zählen in den Summen mit, aber der Agent kann sie nur über die Kategorie beurteilen.`,
    hidePayload: "Nutzlast ausblenden",
    showPayload: "Genau ansehen, was gesendet wird",
    analysisOf: (month: string) => `Analyse ${month}`,
    analysing: "Analysiere …",
    analyse: "Analysieren",
    regenerate: "Neu erzeugen",
    noReport: "Noch keine Analyse für diesen Monat.",
    findings: "Beobachtungen",
    watch: "Im Auge behalten",
    suggestions: "Vorschläge",
    perMonth: "/Monat",
    plans: "Sparpläne",
    noGoals:
      "Noch kein Sparziel angelegt — lege eines unter „Sparziele“ an, dann kann der Agent einen Plan dafür rechnen.",
    calculating: "Rechne …",
    createPlan: "Sparplan erstellen",
    goalFacts: (saved: string, target: string) => `${saved} von ${target}`,
    goalNeeded: (rate: string) => ` · nötig ${rate}/Monat`,
    goalMonthsLeft: (months: number) =>
      months === 1 ? " · noch 1 offener Monat" : ` · noch ${months} offene Monate`,
    feasible: "Machbar",
    notFeasible: "So nicht machbar",
    suggestedRate: "· empfohlene Rate",
    sources: "Woher das Geld kommen kann",
    tips: "Hinweise",
    risks: "Risiken",
    surplus: (month: string) => `Überschuss ${month}:`,
    savingsRate: (rate: string) => `· Sparquote ${rate}`,
    // Subscription run — an equivalent estimate, never an invoice.
    cost: (amount: string) => `ca. ${amount} $`,
  },

  api: {
    unreachable: "Server nicht erreichbar — läuft `npm run dev`?",
    httpError: (status: number) => `Fehler ${status}`,
  },
};

/**
 * Inferred from the German catalog — deliberately WITHOUT `as const`, which
 * would freeze every value to its German string literal and make the English
 * catalog below unassignable. Widened to `string`, it does what we want: same
 * keys, same function signatures, free choice of wording.
 */
export type Messages = typeof de;

const en: Messages = {
  nav: {
    dashboard: "Dashboard",
    goals: "Savings goals",
    agent: "Analysis",
    transactions: "Transactions",
    uncategorized: "Uncategorized",
    import: "Import",
    switchLanguage: "Switch to German",
  },

  common: {
    unknownError: "Unknown error",
    loadError: (message: string) => `Could not load: ${message}`,
    error: (message: string) => `Error: ${message}`,
    cancel: "Cancel",
    saving: "Saving …",
    creating: "Creating …",
    name: "Name",
    date: "Date",
    counterparty: "Counterparty",
    purpose: "Reference",
    amount: "Amount",
    category: "Category",
    month: "Month",
    prevMonth: "Previous month",
    nextMonth: "Next month",
    prevYear: "Previous year",
    nextYear: "Next year",
    euroHint: "(euros)",
    optional: "(optional)",
  },

  categoryKind: {
    income: "Income",
    expense: "Expense",
    transfer: "Transfer",
  },

  accountType: {
    giro: "Current account",
    depot: "Securities account",
    cash: "Cash",
    credit: "Credit card",
  },

  ruleField: {
    counterparty: "Counterparty",
    purpose: "Reference",
    both: "Both",
  },

  dashboard: {
    loading: "Loading month overview …",
    loadingYear: "Loading year overview …",
    yearMode: "Year",
    monthMode: "Month view",
    income: "Income",
    expenses: "Expenses",
    saldo: "Balance",
    savingsRate: "Savings rate",
    transfers: (amount: string) => `Transfers: ${amount}`,
    categoriesIn: (month: string) => `Categories in ${month}`,
    monthComparison: "Month comparison",
    expenseTrends: (top: number, months: number) =>
      `Expense trends (top ${top}, ${months} months)`,
    uncategorizedWarning: (count: number, amount: string) =>
      count === 1
        ? `1 booking (${amount}) uncategorized — figures incomplete`
        : `${count} bookings (${amount}) uncategorized — figures incomplete`,
    groupExpense: "Expenses",
    groupIncome: "Income",
    groupTransfer: "Transfers",
    groupUncategorized: "Uncategorized",
    noBookings: "No bookings this month — normal on the first of the month.",
    bookingCount: (count: number) =>
      count === 1 ? "1 booking" : `${count} bookings`,
    noRange: "No bookings in this range — nothing to compare.",
    noTrend: "No categorized expenses in this range — no trend yet.",
    yearTotal: (year: string) => `Total ${year}`,
  },

  transactions: {
    title: "Transactions",
    allMonths: "All months",
    allLabel: "All",
    singleMonth: "Show a single month",
    loading: "Loading bookings …",
    categoryChangeFailed: (message: string) =>
      `Could not change the category: ${message}`,
    emptyAll: "No transactions yet — import a CSV export under Import.",
    emptyMonth: (month: string) =>
      `No bookings in ${month}. Normal on the first of the month — or an import is still missing.`,
    changeCategory: "Change category",
    noCategory: "— none —",
    choose: "Choose …",
  },

  uncategorized: {
    title: "Uncategorized",
    titleWithCount: (count: number) => `Uncategorized (${count})`,
    loading: "Loading uncategorized bookings …",
    newCategory: "New category",
    assignCategory: "Assign category",
    createRule: "Create rule",
    ruleApplied: (count: number) =>
      count === 1
        ? "Rule applied to 1 booking."
        : `Rule applied to ${count} bookings.`,
    categoryCreated: (name: string) => `Category “${name}” created.`,
    empty:
      "Everything categorized — the queue is empty. New bookings show up here after the next import if no rule matches.",
    categoryNamePlaceholder: "e.g. Credit card (top-up)",
    kind: "Type",
    createCategory: "Create category",
    field: "Field",
    pattern: "Pattern",
    regexHint: "(/…/ for regex)",
  },

  goals: {
    title: "Savings goals",
    newGoal: "New goal",
    loading: "Loading savings goals …",
    empty: "No savings goal yet — create your first one.",
    surplus: (month: string) => `Surplus ${month}:`,
    surplusHint: "— that is what is available to allocate this month.",
    createGoal: "Create goal",
    saveChanges: "Save changes",
    namePlaceholder: "e.g. Emergency fund",
    targetAmount: "Target amount",
    targetDate: "Target date",
    amountPlaceholder: "1,200.00",
    errNameMissing: "Name is missing.",
    errAmountUnreadable:
      "Target amount unreadable — e.g. “1,200”, “1200.50” or “1200,50”.",
    errAmountNotPositive: "Target amount must be greater than €0.00.",
    overdue: "overdue",
    goalTarget: "Target:",
    noTargetDate: " · no target date",
    targetDateIs: (month: string) => ` · target date: ${month}`,
    confirmDelete: "Delete the goal and all its allocations?",
    deleting: "Deleting …",
    confirmDeleteButton: "Really delete?",
    edit: "Edit",
    delete: "Delete",
    requiredRate: "Required rate",
    stillMissing: "Still missing",
    perMonth: "/ month",
    noDateNoRate: "no target date set — without a deadline there is no rate",
    noOpenMonth: (month: string) =>
      `no open month left before ${month} — no rate can be computed`,
    reached: "Goal reached — nothing left to save",
    alreadyReached: "Goal already reached — nothing left to save",
    openMonths: (count: number, month: string | null) => {
      const base = count === 1 ? "1 open month left" : `${count} open months left`;
      return month === null ? base : `${base} until ${month}`;
    },
    progressOf: "of",
    progressStill: "· still",
    whatIf: "Change rate",
    whatIfPlaceholder: "150.00",
    whatIfPrompt: "Enter a rate to see the target month.",
    whatIfUnreadable: "Amount unreadable — e.g. “150” or “150.00”.",
    whatIfZero: "At €0.00 per month the goal is never reached.",
    whatIfDone: "The goal is already reached.",
    whatIfNever: "At this rate the goal is never reached.",
    whatIfResult: (rate: string, month: string, months: number) =>
      `At ${rate} / month: goal reached in ${month} (${
        months === 1 ? "1 month" : `${months} months`
      }).`,
    allocate: "Allocate this month",
    allocatePlaceholder: "0 = remove",
    allocateButton: "Allocate",
    allocErrUnreadable: "Amount unreadable — e.g. “100” or “100.50”.",
    allocErrNegative: "Negative allocations do not exist.",
    allocNone: "Nothing allocated yet. “0” removes an allocation again.",
    allocCurrent: "Currently allocated:",
    allocOverwrite: "— input overwrites, “0” removes.",
  },

  import: {
    title: "Import",
    csvTitle: "CSV import",
    loading: "Loading accounts and presets …",
    noAccount: "No account yet — create an account first, then you can import.",
    noPreset:
      "No import preset available — without a preset no CSV file can be read. Please check the server configuration.",
    account: "Account",
    newAccount: "New account",
    preset: "Preset",
    csvFile: "CSV file",
    submit: "Import",
    submitting: "Importing …",
    failed: (message: string) => `Import failed: ${message}`,
    summary: "Summary",
    imported: "Imported",
    duplicates: "Duplicates skipped",
    autoCategorized: "Auto-categorized",
    uncategorized: "Uncategorized",
    errorRows: "Rows with errors",
    errorLine: (line: number, message: string) => `Line ${line}: ${message}`,
    presetHint:
      "Note: the Sparkasse and ING presets rest on unverified assumptions — if you get “header not found”, please supply anonymized sample rows. VR-Bank is verified against a real export.",
    accountNamePlaceholder: "e.g. VR-Bank credit card",
    accountKind: "Type",
    iban: "IBAN (optional)",
    createAccount: "Create account",
  },

  agent: {
    loading: "Loading …",
    payloadIntro:
      "What gets sent: totals, categories, counterparty names and savings-goal figures —",
    payloadNever: "no payment references, no IBANs, no account names",
    payloadModel: (model: string) => ` Model: ${model}, via your Claude subscription.`,
    payloadCounts: (c: {
      months: number;
      categories: number;
      counterparties: number;
      recurring: number;
      goals: number;
    }) =>
      [
        `${c.months} monthly ${c.months === 1 ? "total" : "totals"}`,
        `${c.categories} ${c.categories === 1 ? "category" : "categories"}`,
        `${c.counterparties} ${c.counterparties === 1 ? "counterparty" : "counterparties"}`,
        `${c.recurring} recurring ${c.recurring === 1 ? "payment" : "payments"}`,
        `${c.goals} savings ${c.goals === 1 ? "goal" : "goals"}`,
      ].join(" · "),
    unnamedOutflow: (count: number, amount: string) =>
      `Plus ${count} bookings without a counterparty field (${amount}) — the bank supplies no name there. They still count towards the totals, but the agent can only judge them by category.`,
    hidePayload: "Hide payload",
    showPayload: "Inspect exactly what gets sent",
    analysisOf: (month: string) => `Analysis ${month}`,
    analysing: "Analysing …",
    analyse: "Analyse",
    regenerate: "Regenerate",
    noReport: "No analysis for this month yet.",
    findings: "Findings",
    watch: "Keep an eye on",
    suggestions: "Suggestions",
    perMonth: "/month",
    plans: "Savings plans",
    noGoals:
      "No savings goal yet — create one under “Savings goals”, then the agent can work out a plan for it.",
    calculating: "Calculating …",
    createPlan: "Create savings plan",
    goalFacts: (saved: string, target: string) => `${saved} of ${target}`,
    goalNeeded: (rate: string) => ` · needs ${rate}/month`,
    goalMonthsLeft: (months: number) =>
      months === 1 ? " · 1 open month left" : ` · ${months} open months left`,
    feasible: "Feasible",
    notFeasible: "Not feasible as planned",
    suggestedRate: "· suggested rate",
    sources: "Where the money can come from",
    tips: "Notes",
    risks: "Risks",
    surplus: (month: string) => `Surplus ${month}:`,
    savingsRate: (rate: string) => `· savings rate ${rate}`,
    cost: (amount: string) => `approx. $${amount}`,
  },

  api: {
    unreachable: "Server unreachable — is `npm run dev` running?",
    httpError: (status: number) => `Error ${status}`,
  },
};

export const MESSAGES: Record<Lang, Messages> = { de, en };
