import type { Database } from "better-sqlite3";
import { buildAgentContext } from "./agent/context";
import type { GoalPlan, MonthReport } from "./agent/schemas";
import { resolveDefaultLang, type UiLang } from "./lib/lang";
import { monthRange, shiftMonth } from "./lib/months";

/**
 * Fake data for the public portfolio deploy (phase 6, decisions.md 2026-08-11).
 * Never runs against Noah's real database — see index.ts, which only calls
 * this when `DEMO_SEED=true`, a variable his own machine never sets.
 *
 * Money, dates, categories: same rules as everywhere else in this codebase
 * (integer cents, "YYYY-MM"/"YYYY-MM-DD" strings, no float). The one
 * deliberate exception is `thisMonthUtc()` below — a demo has to anchor
 * itself to *some* real calendar month or it goes stale the day after it's
 * deployed, and there's no way to know that month without reading the clock
 * once. Everything downstream of that single read is pure string math via
 * lib/months.ts, same as the rest of the app.
 *
 * Language (phase 7, decisions.md 2026-08-15): counterparties, purposes, the
 * goal name and the two hand-authored reports follow the deployment's default
 * language, so an English demo is not full of German merchant names. Category
 * names are NOT in here — they come from migration 002 and are translated at
 * render time, because they are the same rows Noah's real database has.
 */

/** The one Date() call in this file. Mirrors web/src/lib/month.ts's currentMonth() — a display default, not a persisted value. */
function thisMonthUtc(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

// Mirrors web/src/lib/format.ts exactly: German puts the symbol last
// ("780,00 €"), English first ("€780.00"). The report prose has to read the
// same way the UI renders the very same figure two lines below it.
const AMOUNT_FMT: Record<UiLang, Intl.NumberFormat> = {
  de: new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  en: new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};

function euro(cents: number, lang: UiLang): string {
  const sign = cents < 0 ? "-" : "";
  const value = AMOUNT_FMT[lang].format(Math.abs(cents) / 100);
  return lang === "de" ? `${sign}${value} €` : `${sign}€${value}`;
}

/** Counterparties, purposes and the goal name — the strings that land in rows. */
interface DemoNames {
  employer: string;
  salaryPurpose: string;
  landlord: string;
  rentPurpose: string;
  transitOperator: string;
  transitPurpose: string;
  subscriptionPurpose: string;
  grocer: string;
  groceryPurpose: string;
  leisureVenue: string;
  leisurePurpose: string;
  ownTransfer: string;
  savingsPurpose: string;
  goalName: string;
  modelLabel: string;
}

// Spotify and Netflix keep their real legal names in both languages: they are
// brands, and the subscription price increase the demo report describes is
// easier to believe under a name a reader recognises.
const NAMES: Record<UiLang, DemoNames> = {
  de: {
    employer: "Muster Arbeitgeber GmbH",
    salaryPurpose: "Gehalt",
    landlord: "Hausverwaltung Beispiel KG",
    rentPurpose: "Miete",
    transitOperator: "Verkehrsverbund Beispiel",
    transitPurpose: "Deutschlandticket",
    subscriptionPurpose: "Abo",
    grocer: "REWE Markt",
    groceryPurpose: "Einkauf",
    leisureVenue: "Kino/Restaurant Beispiel",
    leisurePurpose: "Freizeit",
    ownTransfer: "Eigene Überweisung",
    savingsPurpose: "Sparen",
    goalName: "Notgroschen",
    modelLabel: "demo (vorbereitet)",
  },
  en: {
    employer: "Example Employer Ltd",
    salaryPurpose: "Salary",
    landlord: "Example Property Management",
    rentPurpose: "Rent",
    transitOperator: "Example Transit Authority",
    transitPurpose: "Monthly transit pass",
    subscriptionPurpose: "Subscription",
    grocer: "Example Supermarket",
    groceryPurpose: "Groceries",
    leisureVenue: "Example Cinema/Restaurant",
    leisurePurpose: "Leisure",
    ownTransfer: "Own transfer",
    savingsPurpose: "Savings",
    goalName: "Emergency fund",
    modelLabel: "demo (pre-baked)",
  },
};

/** True once anything has been imported — real usage or a prior demo seed. */
export function isDemoSeeded(db: Database): boolean {
  const row = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
  return row.n > 0;
}

/**
 * Populate an EMPTY database with six months of fake transactions, one
 * savings goal, and two hand-authored (not model-generated) agent reports so
 * the analysis view has something to show without spending a call on first
 * load. Refuses silently if the database already has data — this function
 * exists to fill an empty demo container, never to touch a real one.
 *
 * `lang` defaults to the deployment's configured language, and to German when
 * nothing is configured — the same fallback as GET /api/config.
 */
export function seedDemoData(db: Database, lang: UiLang = resolveDefaultLang()): void {
  if (isDemoSeeded(db)) return;

  const names = NAMES[lang];
  const accountId = (
    db.prepare("SELECT id FROM accounts WHERE name = 'Girokonto'").get() as { id: number }
  ).id;
  const catId = (name: string): number =>
    (db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as { id: number }).id;

  const current = thisMonthUtc();
  // months[0..4] = five full months; months[5] = current, deliberately thin
  // (a real "this month" is always partial) — the same shape Noah's own
  // account has whenever he opens the app mid-month.
  const months = monthRange(shiftMonth(current, -5), current);
  const reportMonth = months[months.length - 2] as string; // last FULL month

  let n = 0;
  const tx = (date: string, cents: number, who: string, purpose: string, category: string): void => {
    db.prepare(
      `INSERT INTO transactions
         (account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(accountId, date, cents, who, purpose, catId(category), `demo-${n++}`);
  };

  // Groceries and leisure vary a little month to month — fixed, not random,
  // so the demo is identical on every restart and its own tests are exact.
  const groceries = [
    [-3450, -2890, -4120],
    [-2980, -3510, -3990],
    [-4210, -2760, -3340],
    [-3120, -3870, -2990],
    [-3660, -4030, -2810],
    [-2940], // current month: thin
  ];
  const leisure = [
    [-4500, -3000],
    [-2800, -5200],
    [-6100],
    [-3400, -2600],
    [-5000, -1800],
    [-2200], // current month: thin
  ];

  months.forEach((month, i) => {
    const isCurrent = i === months.length - 1;

    tx(`${month}-01`, 210000, names.employer, names.salaryPurpose, "Gehalt/Minijob");
    tx(`${month}-02`, -78000, names.landlord, names.rentPurpose, "Miete/Wohnen");
    tx(`${month}-03`, -4900, names.transitOperator, names.transitPurpose, "Mobilität");

    // Spotify's price increase lands exactly in reportMonth and stays there —
    // the same "watch"-worthy pattern proven in agent-context.test.ts, so the
    // hand-written report below can describe it and have it actually be true.
    const spotifyCents = i >= months.length - 2 ? -1199 : -999;
    tx(`${month}-04`, spotifyCents, "Spotify AB", names.subscriptionPurpose, "Abos");
    tx(`${month}-05`, -1299, "Netflix International BV", names.subscriptionPurpose, "Abos");

    for (const [j, cents] of groceries[i]!.entries()) {
      tx(`${month}-${String(8 + j * 3).padStart(2, "0")}`, cents, names.grocer, names.groceryPurpose, "Lebensmittel");
    }
    for (const [j, cents] of leisure[i]!.entries()) {
      tx(`${month}-${String(18 + j * 4).padStart(2, "0")}`, cents, names.leisureVenue, names.leisurePurpose, "Freizeit");
    }

    if (!isCurrent) {
      tx(`${month}-06`, -15000, names.ownTransfer, names.savingsPurpose, "Sparen/Depot");
    }
  });

  // One goal, funded by the same 150 €/month the transfers above show —
  // two of those months are already allocated, the rest still open.
  const targetDate = `${shiftMonth(current, 8)}-28`;
  const goalId = Number(
    db
      .prepare("INSERT INTO goals (name, target_cents, target_date) VALUES (?, ?, ?)")
      .run(names.goalName, 300000, targetDate).lastInsertRowid
  );
  const allocatedMonths = months.slice(2, 4); // two months before reportMonth
  for (const month of allocatedMonths) {
    db.prepare(
      "INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (?, ?, ?)"
    ).run(goalId, month, 15000);
  }

  seedPrebakedReports(db, reportMonth, goalId, lang);
}

/* --- Report wording -------------------------------------------------------- */

/**
 * The prose of the two pre-baked reports, per language.
 *
 * These are hand-authored, so writing an English version is authoring, not
 * translating: it is explicitly NOT the case the phase-7 decision excluded.
 * That exclusion protects reports the MODEL produced, whose figures were
 * checked in German on 2026-08-11 and must not be re-worded after the fact.
 * Here every figure is passed in already formatted from the same
 * buildAgentContext() call in both languages, so neither wording can drift
 * from the data it describes.
 */
interface ReportText {
  monthHeadline: (month: string, saldo: string) => string;
  rentTitle: string;
  rentDetail: (amount: string) => string;
  groceriesTitle: string;
  groceriesDetail: (count: number, amount: string) => string;
  spotifyTitle: string;
  spotifyDetail: (typical: string, latest: string) => string;
  keepRateTitle: string;
  keepRateDetail: string;
  goalHeadline: (name: string, rate: string) => string;
  goalHeadlineNoDate: (name: string) => string;
  goalAssessment: (saved: string, target: string, surplus: string) => string;
  sourceCovers: (transfer: string) => string;
  sourceGap: (transfer: string, gap: string) => string;
  tipKeepTitle: string;
  tipKeepDetail: string;
  tipRaiseTitle: string;
  tipRaiseDetail: (from: string, to: string) => string;
  tipAdjustDetail: string;
  risk: string;
}

const REPORT_TEXT: Record<UiLang, ReportText> = {
  de: {
    monthHeadline: (month, saldo) => `${month} schließt mit einem Überschuss von ${saldo}.`,
    rentTitle: "Miete bleibt der größte feste Posten",
    rentDetail: (amount) =>
      `Mit ${amount} ist die Miete unverändert der größte Ausgabenposten des Monats.`,
    groceriesTitle: "Lebensmittel über mehrere Einkäufe verteilt",
    groceriesDetail: (count, amount) => `${count} Einkäufe summieren sich auf ${amount}.`,
    spotifyTitle: "Spotify ist teurer geworden",
    spotifyDetail: (typical, latest) =>
      `Von typischerweise ${typical} auf zuletzt ${latest} gestiegen — ein Blick auf den Tarif lohnt sich.`,
    keepRateTitle: "Sparrate beibehalten",
    keepRateDetail:
      "Der monatliche Transfer ins Sparziel läuft planmäßig und lässt sich bei stabilem Überschuss halten.",
    goalHeadline: (name, rate) => `Mit ${rate} im Monat ist "${name}" erreichbar.`,
    goalHeadlineNoDate: (name) => `"${name}" hat noch kein festes Zieldatum.`,
    goalAssessment: (saved, target, surplus) =>
      `Bereits ${saved} von ${target} sind zugewiesen. Bei einem Monatsüberschuss von ${surplus} liegt die nötige Rate deutlich darunter.`,
    sourceCovers: (transfer) =>
      `Der laufende monatliche Transfer von ${transfer} deckt die nötige Rate bereits vollständig.`,
    sourceGap: (transfer, gap) =>
      `Der laufende monatliche Transfer deckt ${transfer} der nötigen Rate; es fehlen noch ${gap}.`,
    tipKeepTitle: "Dauerauftrag beibehalten",
    tipKeepDetail:
      "Der bestehende Automatismus deckt die nötige Rate bereits — keine Änderung nötig.",
    tipRaiseTitle: "Dauerauftrag erhöhen",
    tipRaiseDetail: (from, to) =>
      `Von ${from} auf ${to} im Monat anheben, um die Rate ohne zusätzlichen Aufwand zu erreichen.`,
    tipAdjustDetail: "Den bestehenden Dauerauftrag an die nötige Rate anpassen.",
    risk: "Ein größerer Einmalkauf in einem der offenen Monate verschiebt das Ziel nach hinten.",
  },
  en: {
    monthHeadline: (month, saldo) => `${month} closes with a surplus of ${saldo}.`,
    rentTitle: "Rent remains the largest fixed cost",
    rentDetail: (amount) =>
      `At ${amount}, rent is still the single largest expense of the month.`,
    groceriesTitle: "Groceries spread across several shops",
    groceriesDetail: (count, amount) => `${count} shopping trips add up to ${amount}.`,
    spotifyTitle: "Spotify got more expensive",
    spotifyDetail: (typical, latest) =>
      `Up from a typical ${typical} to ${latest} most recently — worth a look at the plan.`,
    keepRateTitle: "Keep the savings rate",
    keepRateDetail:
      "The monthly transfer into the savings goal is on schedule and can be sustained while the surplus holds.",
    goalHeadline: (name, rate) => `At ${rate} a month, "${name}" is within reach.`,
    goalHeadlineNoDate: (name) => `"${name}" has no target date set yet.`,
    goalAssessment: (saved, target, surplus) =>
      `${saved} of ${target} has been allocated so far. Against a monthly surplus of ${surplus}, the required rate sits well below it.`,
    sourceCovers: (transfer) =>
      `The standing monthly transfer of ${transfer} already covers the required rate in full.`,
    sourceGap: (transfer, gap) =>
      `The standing monthly transfer covers ${transfer} of the required rate; ${gap} is still missing.`,
    tipKeepTitle: "Keep the standing order",
    tipKeepDetail: "The existing automation already covers the required rate — no change needed.",
    tipRaiseTitle: "Raise the standing order",
    tipRaiseDetail: (from, to) =>
      `Increase it from ${from} to ${to} a month to hit the rate without any extra effort.`,
    tipAdjustDetail: "Adjust the existing standing order to the required rate.",
    risk: "One larger one-off purchase in any of the open months pushes the target back.",
  },
};

/**
 * Hand-authored, not model-generated — the point is to show the feature
 * immediately without spending a real call. Every number below is READ from
 * a real buildAgentContext() call, never guessed: if the seed data above
 * changes, these reports stay correct automatically instead of silently
 * drifting from the numbers they claim to describe.
 */
function seedPrebakedReports(
  db: Database,
  reportMonth: string,
  goalId: number,
  lang: UiLang
): void {
  const t = REPORT_TEXT[lang];
  const money = (cents: number): string => euro(cents, lang);

  const context = buildAgentContext(db, reportMonth);
  // Category names are the German rows from migration 002 in every language —
  // they are translated for display, never in the database.
  const rent = context.categories.find((c) => c.name === "Miete/Wohnen");
  const groceriesCat = context.categories.find((c) => c.name === "Lebensmittel");
  const spotify = context.recurring.find((r) => r.name === "Spotify AB");
  const goal = context.goals.find((g) => g.id === goalId);
  if (!rent || !groceriesCat || !spotify || !goal) {
    // Guards a coding mistake in the seed data above, not a runtime
    // condition — fail loudly rather than persist a report about numbers
    // that were supposed to exist and didn't.
    throw new Error("Demo-Seed: erwartete Kategorie/Empfänger/Ziel fehlt im Kontext");
  }

  const monthReport: MonthReport = {
    headline: t.monthHeadline(reportMonth, money(context.totals.saldo_cents)),
    findings: [
      {
        title: t.rentTitle,
        detail: t.rentDetail(money(rent.sum_cents)),
        amount_cents: rent.sum_cents,
        category: "Miete/Wohnen",
      },
      {
        title: t.groceriesTitle,
        detail: t.groceriesDetail(groceriesCat.count, money(groceriesCat.sum_cents)),
        amount_cents: groceriesCat.sum_cents,
        category: "Lebensmittel",
      },
    ],
    watch: [
      {
        title: t.spotifyTitle,
        detail: t.spotifyDetail(money(spotify.typical_cents), money(spotify.latest_cents)),
      },
    ],
    suggestions: [
      {
        title: t.keepRateTitle,
        detail: t.keepRateDetail,
        monthly_cents: 15000,
      },
    ],
  };

  // The seeded transfer (15000 cents/month) and the required rate are two
  // independently computed numbers — do not assert a relationship between
  // them ("covers it exactly") without checking it. A demo report that
  // claims something the numbers don't back up would violate the exact
  // rigor the rest of this app enforces.
  const transferCents = 15000;
  const requiredCents = goal.required_monthly_cents;
  const gapCents = requiredCents !== null ? requiredCents - transferCents : null;
  const transferCoversRequired = gapCents !== null && gapCents <= 0;

  const goalPlan: GoalPlan = {
    headline:
      requiredCents !== null
        ? t.goalHeadline(goal.name, money(requiredCents))
        : t.goalHeadlineNoDate(goal.name),
    assessment: t.goalAssessment(
      money(goal.saved_cents),
      money(goal.target_cents),
      money(context.totals.saldo_cents)
    ),
    feasible: true,
    suggested_monthly_cents: requiredCents,
    sources: [
      {
        category: "Sparen/Depot",
        monthly_cents: transferCents,
        rationale: transferCoversRequired
          ? t.sourceCovers(money(transferCents))
          : t.sourceGap(money(transferCents), money(gapCents ?? 0)),
      },
    ],
    tips: transferCoversRequired
      ? [{ title: t.tipKeepTitle, detail: t.tipKeepDetail }]
      : [
          {
            title: t.tipRaiseTitle,
            detail:
              requiredCents !== null
                ? t.tipRaiseDetail(money(transferCents), money(requiredCents))
                : t.tipAdjustDetail,
          },
        ],
    risks: [t.risk],
  };

  const modelLabel = NAMES[lang].modelLabel;
  const insertReport = db.prepare(
    `INSERT INTO agent_reports
       (kind, subject, context_month, body_json, context_json, model, cost_usd_micros)
     VALUES (?, ?, ?, ?, ?, ?, 0)`
  );
  insertReport.run("month", reportMonth, reportMonth, JSON.stringify(monthReport), JSON.stringify(context), modelLabel);
  insertReport.run("goal", String(goalId), reportMonth, JSON.stringify(goalPlan), JSON.stringify(context), modelLabel);
}
