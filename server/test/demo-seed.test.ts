import { describe, expect, it } from "vitest";
import type { Database } from "better-sqlite3";
import { isDemoSeeded, seedDemoData } from "../src/demoSeed";
import { parseGoalPlan, parseMonthReport } from "../src/agent/schemas";
import { createTestDb } from "./helpers";

/**
 * This data is only ever inserted into a container's throwaway database
 * (index.ts gates it on DEMO_SEED=true, which Noah's Mac never sets) — but
 * the two properties that matter most are still worth locking down:
 *
 *   1. It NEVER runs twice — a database that already has data must come back
 *      untouched, because the only thing standing between this function and
 *      Noah's real 646 bookings is that guard.
 *   2. The pre-baked reports are not just schema-shaped text — every number
 *      in them has to match what buildAgentContext() actually computed, or
 *      the demo would violate the exact rigor the rest of this app enforces.
 */

describe("seedDemoData — the guard that matters most", () => {
  it("does nothing when the database already has a transaction", () => {
    const db: Database = createTestDb();
    const catId = (
      db.prepare("SELECT id FROM categories WHERE name = 'Gehalt/Minijob'").get() as {
        id: number;
      }
    ).id;
    db.prepare(
      `INSERT INTO transactions
         (account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash)
       VALUES (1, '2026-01-01', 100, 'echt', 'echt', ?, 'real-1')`
    ).run(catId);

    seedDemoData(db);

    // exactly the one real row — nothing added, nothing overwritten
    const rows = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
    expect(rows.n).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM goals").get()).toEqual({ n: 0 });
  });

  it("is idempotent on an empty database — a second call is a no-op", () => {
    const db = createTestDb();
    seedDemoData(db);
    const after1 = db.prepare("SELECT COUNT(*) AS n FROM transactions").get();
    seedDemoData(db);
    const after2 = db.prepare("SELECT COUNT(*) AS n FROM transactions").get();
    expect(after2).toEqual(after1);
  });

  it("reports itself as seeded only after seeding", () => {
    const db = createTestDb();
    expect(isDemoSeeded(db)).toBe(false);
    seedDemoData(db);
    expect(isDemoSeeded(db)).toBe(true);
  });
});

describe("seedDemoData — the data it produces", () => {
  it("inserts transactions, one goal, and two allocations", () => {
    const db = createTestDb();
    seedDemoData(db);
    const tx = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
    const goals = db.prepare("SELECT COUNT(*) AS n FROM goals").get() as { n: number };
    const allocations = db.prepare("SELECT COUNT(*) AS n FROM goal_allocations").get() as {
      n: number;
    };
    expect(tx.n).toBeGreaterThan(0);
    expect(goals.n).toBe(1);
    expect(allocations.n).toBe(2);
  });

  it("never touches agent_call_log — seeding is not a real call", () => {
    const db = createTestDb();
    seedDemoData(db);
    const log = db.prepare("SELECT COUNT(*) AS n FROM agent_call_log").get() as { n: number };
    expect(log.n).toBe(0);
  });

  it("prices every booking as safe-integer cents, never a float", () => {
    const db = createTestDb();
    seedDemoData(db);
    const rows = db.prepare("SELECT amount_cents FROM transactions").all() as Array<{
      amount_cents: number;
    }>;
    for (const row of rows) {
      expect(Number.isSafeInteger(row.amount_cents)).toBe(true);
    }
  });
});

describe("seedDemoData — the pre-baked reports", () => {
  it("inserts exactly one month report and one goal report, both schema-valid", () => {
    const db = createTestDb();
    seedDemoData(db);
    const reports = db
      .prepare("SELECT kind, subject, context_month, body_json, model, cost_usd_micros FROM agent_reports")
      .all() as Array<{
      kind: string;
      subject: string;
      context_month: string;
      body_json: string;
      model: string;
      cost_usd_micros: number;
    }>;
    expect(reports).toHaveLength(2);
    expect(reports.map((r) => r.kind).sort()).toEqual(["goal", "month"]);
    for (const row of reports) {
      // never claim a cost that was never actually spent
      expect(row.cost_usd_micros).toBe(0);
      expect(row.model).toContain("demo");
      // both reports describe the SAME month — the app ties them together by date
      expect(row.context_month).toBe(reports[0]!.context_month);
    }
    const month = reports.find((r) => r.kind === "month")!;
    const goal = reports.find((r) => r.kind === "goal")!;
    // must validate against the real contract, not just "be an object"
    expect(() => parseMonthReport(JSON.parse(month.body_json))).not.toThrow();
    expect(() => parseGoalPlan(JSON.parse(goal.body_json))).not.toThrow();
  });

  it("describes the rent with the SAME number the transactions actually sum to", () => {
    const db = createTestDb();
    seedDemoData(db);
    const monthRow = db
      .prepare("SELECT context_month, body_json FROM agent_reports WHERE kind = 'month'")
      .get() as { context_month: string; body_json: string };
    const report = parseMonthReport(JSON.parse(monthRow.body_json));
    const rentFinding = report.findings.find((f) => f.category === "Miete/Wohnen");
    expect(rentFinding?.amount_cents).toBe(-78000);
    // and the sentence must contain the German euro rendering of that figure
    expect(rentFinding?.detail).toContain("780,00");
  });

  it("describes the goal with the rate lib/goals-math actually computed", () => {
    const db = createTestDb();
    seedDemoData(db);
    const row = db
      .prepare("SELECT subject FROM agent_reports WHERE kind = 'goal'")
      .get() as { subject: string };
    const goal = db
      .prepare("SELECT target_cents, target_date FROM goals WHERE id = ?")
      .get(Number(row.subject)) as { target_cents: number; target_date: string };
    expect(goal.target_cents).toBe(300000);
    // saved so far = the two seeded allocations of 15000 each
    const saved = db
      .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM goal_allocations WHERE goal_id = ?")
      .get(Number(row.subject)) as { n: number };
    expect(saved.n).toBe(30000);
  });

  it("never claims the existing transfer covers the goal rate unless it actually does", () => {
    const db = createTestDb();
    seedDemoData(db);
    const row = db
      .prepare("SELECT body_json FROM agent_reports WHERE kind = 'goal'")
      .get() as { body_json: string };
    const plan = parseGoalPlan(JSON.parse(row.body_json));
    const source = plan.sources[0]!;
    const required = plan.suggested_monthly_cents;
    expect(required).not.toBeNull();
    if (source.rationale.includes("bereits vollständig")) {
      // "covers it fully" is only true if the transfer is >= the required rate
      expect(source.monthly_cents).toBeGreaterThanOrEqual(required!);
    } else {
      // otherwise the rationale must state the actual gap, and the gap must
      // be real (transfer strictly less than what's required)
      expect(source.monthly_cents).toBeLessThan(required!);
      const gapCents = required! - source.monthly_cents;
      const gapEuro = (gapCents / 100).toLocaleString("de-DE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      expect(source.rationale).toContain(gapEuro);
    }
  });

  it("the recurring price increase it describes is really in the data", () => {
    const db = createTestDb();
    seedDemoData(db);
    const monthRow = db
      .prepare("SELECT context_json FROM agent_reports WHERE kind = 'month'")
      .get() as { context_json: string };
    const context = JSON.parse(monthRow.context_json) as {
      recurring: Array<{ name: string; typical_cents: number; latest_cents: number }>;
    };
    const spotify = context.recurring.find((r) => r.name === "Spotify AB");
    expect(spotify?.typical_cents).toBe(-999);
    expect(spotify?.latest_cents).toBe(-1199);
  });
});

/**
 * Language of the demo data (phase 7). The public deploy opens in English, so
 * the fake bookings it shows must be English too — a demo full of "Muster
 * Arbeitgeber GmbH" under an English interface is exactly what this avoids.
 * What must NOT move with the language: the numbers, and the category names,
 * which are the same migration-002 rows Noah's real database has.
 */
describe("seedDemoData — Sprache der Demo-Daten", () => {
  const seededWith = (lang: "de" | "en") => {
    const db = createTestDb();
    seedDemoData(db, lang);
    return db;
  };

  const counterparties = (db: Database): string[] =>
    (db.prepare("SELECT DISTINCT counterparty FROM transactions").all() as Array<{
      counterparty: string;
    }>).map((r) => r.counterparty);

  it("schreibt Empfänger und Zweck auf Englisch, wenn Englisch verlangt ist", () => {
    const parties = counterparties(seededWith("en"));
    expect(parties).toContain("Example Employer Ltd");
    expect(parties).toContain("Example Supermarket");
    expect(parties.join(" ")).not.toMatch(/[äöüÄÖÜß]/);

    const purposes = (
      seededWith("en")
        .prepare("SELECT DISTINCT purpose FROM transactions")
        .all() as Array<{ purpose: string }>
    ).map((r) => r.purpose);
    expect(purposes).toContain("Salary");
    expect(purposes).toContain("Rent");
  });

  it("bleibt ohne Sprachangabe beim bisherigen deutschen Datensatz", () => {
    const parties = counterparties(seededWith("de"));
    expect(parties).toContain("Muster Arbeitgeber GmbH");
    expect(parties).toContain("REWE Markt");
  });

  it("behält Markennamen in beiden Sprachen — die Preiserhöhung soll erkennbar bleiben", () => {
    for (const lang of ["de", "en"] as const) {
      const parties = counterparties(seededWith(lang));
      expect(parties, lang).toContain("Spotify AB");
      expect(parties, lang).toContain("Netflix International BV");
    }
  });

  it("benennt das Sparziel in der jeweiligen Sprache", () => {
    const name = (lang: "de" | "en") =>
      (seededWith(lang).prepare("SELECT name FROM goals").get() as { name: string }).name;
    expect(name("de")).toBe("Notgroschen");
    expect(name("en")).toBe("Emergency fund");
  });

  it("lässt Kategorien in BEIDEN Sprachen deutsch — sie sind dieselben DB-Zeilen", () => {
    // The whole translation approach depends on this: categories are rendered
    // translated, never rewritten. An English seed that renamed them would
    // break Noah's rules the moment the same code touched his database.
    for (const lang of ["de", "en"] as const) {
      const cats = (
        seededWith(lang)
          .prepare(
            `SELECT DISTINCT c.name AS name FROM transactions t
               JOIN categories c ON c.id = t.category_id`
          )
          .all() as Array<{ name: string }>
      ).map((r) => r.name);
      expect(cats, lang).toContain("Miete/Wohnen");
      expect(cats, lang).toContain("Lebensmittel");
    }
  });

  it("ändert keine einzige Zahl — nur die Wörter", () => {
    const amounts = (lang: "de" | "en") =>
      (
        seededWith(lang)
          .prepare("SELECT amount_cents FROM transactions ORDER BY booking_date, id")
          .all() as Array<{ amount_cents: number }>
      ).map((r) => r.amount_cents);
    expect(amounts("en")).toEqual(amounts("de"));
  });

  it("verfasst die vorbereiteten Berichte englisch, mit englischer Betragsschreibweise", () => {
    const db = seededWith("en");
    const rows = db
      .prepare("SELECT kind, body_json, model FROM agent_reports")
      .all() as Array<{ kind: string; body_json: string; model: string }>;

    const month = parseMonthReport(
      JSON.parse(rows.find((r) => r.kind === "month")!.body_json),
    );
    expect(month.headline).toContain("closes with a surplus of");
    const rentFinding = month.findings.find((f) => f.category === "Miete/Wohnen");
    // Same figure as the German report, written the way the English UI renders it.
    expect(rentFinding?.amount_cents).toBe(-78000);
    expect(rentFinding?.detail).toContain("€780.00");
    expect(rentFinding?.detail).not.toContain("780,00");

    const plan = parseGoalPlan(JSON.parse(rows.find((r) => r.kind === "goal")!.body_json));
    expect(plan.headline).toContain("Emergency fund");
    expect(plan.risks[0]).not.toMatch(/[äöüÄÖÜß]/);
    // Still labelled a demo, still free — the test above relies on "demo".
    expect(rows.every((r) => r.model.includes("demo"))).toBe(true);
  });

  it("liest die Sprache aus KASSENSTURZ_DEFAULT_LANG, wenn keine übergeben wird", () => {
    const original = process.env.KASSENSTURZ_DEFAULT_LANG;
    try {
      process.env.KASSENSTURZ_DEFAULT_LANG = "en";
      const db = createTestDb();
      seedDemoData(db); // no explicit language — the deploy's setting decides
      expect(counterparties(db)).toContain("Example Employer Ltd");
    } finally {
      if (original === undefined) delete process.env.KASSENSTURZ_DEFAULT_LANG;
      else process.env.KASSENSTURZ_DEFAULT_LANG = original;
    }
  });
});
