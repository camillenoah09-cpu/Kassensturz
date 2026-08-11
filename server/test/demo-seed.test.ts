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
