import type { Database } from "better-sqlite3";
import { buildAgentContext } from "./agent/context";
import type { GoalPlan, MonthReport } from "./agent/schemas";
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
 */

/** The one Date() call in this file. Mirrors web/src/lib/month.ts's currentMonth() — a display default, not a persisted value. */
function thisMonthUtc(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function euro(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const value = (Math.abs(cents) / 100).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${value} €`;
}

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
 */
export function seedDemoData(db: Database): void {
  if (isDemoSeeded(db)) return;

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

    tx(`${month}-01`, 210000, "Muster Arbeitgeber GmbH", "Gehalt", "Gehalt/Minijob");
    tx(`${month}-02`, -78000, "Hausverwaltung Beispiel KG", "Miete", "Miete/Wohnen");
    tx(`${month}-03`, -4900, "Verkehrsverbund Beispiel", "Deutschlandticket", "Mobilität");

    // Spotify's price increase lands exactly in reportMonth and stays there —
    // the same "watch"-worthy pattern proven in agent-context.test.ts, so the
    // hand-written report below can describe it and have it actually be true.
    const spotifyCents = i >= months.length - 2 ? -1199 : -999;
    tx(`${month}-04`, spotifyCents, "Spotify AB", "Abo", "Abos");
    tx(`${month}-05`, -1299, "Netflix International BV", "Abo", "Abos");

    for (const [j, cents] of groceries[i]!.entries()) {
      tx(`${month}-${String(8 + j * 3).padStart(2, "0")}`, cents, "REWE Markt", "Einkauf", "Lebensmittel");
    }
    for (const [j, cents] of leisure[i]!.entries()) {
      tx(`${month}-${String(18 + j * 4).padStart(2, "0")}`, cents, "Kino/Restaurant Beispiel", "Freizeit", "Freizeit");
    }

    if (!isCurrent) {
      tx(`${month}-06`, -15000, "Eigene Überweisung", "Sparen", "Sparen/Depot");
    }
  });

  // One goal, funded by the same 150 €/month the transfers above show —
  // two of those months are already allocated, the rest still open.
  const targetDate = `${shiftMonth(current, 8)}-28`;
  const goalId = Number(
    db
      .prepare("INSERT INTO goals (name, target_cents, target_date) VALUES (?, ?, ?)")
      .run("Notgroschen", 300000, targetDate).lastInsertRowid
  );
  const allocatedMonths = months.slice(2, 4); // two months before reportMonth
  for (const month of allocatedMonths) {
    db.prepare(
      "INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (?, ?, ?)"
    ).run(goalId, month, 15000);
  }

  seedPrebakedReports(db, reportMonth, goalId);
}

/**
 * Hand-authored, not model-generated — the point is to show the feature
 * immediately without spending a real call. Every number below is READ from
 * a real buildAgentContext() call, never guessed: if the seed data above
 * changes, these reports stay correct automatically instead of silently
 * drifting from the numbers they claim to describe.
 */
function seedPrebakedReports(db: Database, reportMonth: string, goalId: number): void {
  const context = buildAgentContext(db, reportMonth);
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
    headline: `${reportMonth} schließt mit einem Überschuss von ${euro(context.totals.saldo_cents)}.`,
    findings: [
      {
        title: "Miete bleibt der größte feste Posten",
        detail: `Mit ${euro(rent.sum_cents)} ist die Miete unverändert der größte Ausgabenposten des Monats.`,
        amount_cents: rent.sum_cents,
        category: "Miete/Wohnen",
      },
      {
        title: "Lebensmittel über mehrere Einkäufe verteilt",
        detail: `${groceriesCat.count} Einkäufe summieren sich auf ${euro(groceriesCat.sum_cents)}.`,
        amount_cents: groceriesCat.sum_cents,
        category: "Lebensmittel",
      },
    ],
    watch: [
      {
        title: "Spotify ist teurer geworden",
        detail: `Von typischerweise ${euro(spotify.typical_cents)} auf zuletzt ${euro(spotify.latest_cents)} gestiegen — ein Blick auf den Tarif lohnt sich.`,
      },
    ],
    suggestions: [
      {
        title: "Sparrate beibehalten",
        detail: "Der monatliche Transfer ins Sparziel läuft planmäßig und lässt sich bei stabilem Überschuss halten.",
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
        ? `Mit ${euro(requiredCents)} im Monat ist "${goal.name}" erreichbar.`
        : `"${goal.name}" hat noch kein festes Zieldatum.`,
    assessment: `Bereits ${euro(goal.saved_cents)} von ${euro(goal.target_cents)} sind zugewiesen. Bei einem Monatsüberschuss von ${euro(context.totals.saldo_cents)} liegt die nötige Rate deutlich darunter.`,
    feasible: true,
    suggested_monthly_cents: requiredCents,
    sources: [
      {
        category: "Sparen/Depot",
        monthly_cents: transferCents,
        rationale: transferCoversRequired
          ? `Der laufende monatliche Transfer von ${euro(transferCents)} deckt die nötige Rate bereits vollständig.`
          : `Der laufende monatliche Transfer deckt ${euro(transferCents)} der nötigen Rate; es fehlen noch ${euro(gapCents ?? 0)}.`,
      },
    ],
    tips: transferCoversRequired
      ? [
          {
            title: "Dauerauftrag beibehalten",
            detail: "Der bestehende Automatismus deckt die nötige Rate bereits — keine Änderung nötig.",
          },
        ]
      : [
          {
            title: "Dauerauftrag erhöhen",
            detail:
              requiredCents !== null
                ? `Von ${euro(transferCents)} auf ${euro(requiredCents)} im Monat anheben, um die Rate ohne zusätzlichen Aufwand zu erreichen.`
                : "Den bestehenden Dauerauftrag an die nötige Rate anpassen.",
          },
        ],
    risks: ["Ein größerer Einmalkauf in einem der offenen Monate verschiebt das Ziel nach hinten."],
  };

  const insertReport = db.prepare(
    `INSERT INTO agent_reports
       (kind, subject, context_month, body_json, context_json, model, cost_usd_micros)
     VALUES (?, ?, ?, ?, ?, ?, 0)`
  );
  insertReport.run("month", reportMonth, reportMonth, JSON.stringify(monthReport), JSON.stringify(context), "demo (vorbereitet)");
  insertReport.run("goal", String(goalId), reportMonth, JSON.stringify(goalPlan), JSON.stringify(context), "demo (vorbereitet)");
}
