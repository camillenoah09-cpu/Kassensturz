import { beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createApp } from "../src/app";
import { createTestDb } from "./helpers";

/**
 * QA: adversarial aggregation checks (Phase-2 gate). Every expected number is
 * hand-computed in a comment next to the assertion — if a test fails, the
 * arithmetic to argue about is right there. Complements summary.test.ts with
 * mixed-sign kinds (Storno/refund), hard month boundaries, year rollover and
 * the byCategory<->totals consistency invariant.
 */

let db: Database;
let app: Hono;
let hashCounter = 0;

beforeEach(() => {
  db = createTestDb();
  app = createApp(db);
  hashCounter = 0;
});

function categoryId(name: string): number {
  const row = db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as
    | { id: number }
    | undefined;
  if (!row) throw new Error(`Testkategorie fehlt: ${name}`);
  return row.id;
}

function insertTx(opts: {
  date: string;
  cents: number;
  category?: string | null;
  accountId?: number;
}): void {
  const catId = opts.category ? categoryId(opts.category) : null;
  db.prepare(
    `INSERT INTO transactions (account_id, booking_date, amount_cents, category_id, import_hash)
     VALUES (?, ?, ?, ?, ?)`
  ).run(opts.accountId ?? 1, opts.date, opts.cents, catId, `qa-hash-${hashCounter++}`);
}

async function get(path: string): Promise<{ status: number; body: any }> {
  const res = await app.request(path);
  return { status: res.status, body: await res.json() };
}

/**
 * A deliberately nasty July 2026:
 * - income with a salary Storno (negative amount in an income category)
 * - expense with a refund (positive amount in an expense category)
 * - transfers in both directions
 * - uncategorized with mixed signs
 * - bookings on the 1st and 31st (must count) and on 2026-06-30 / 2026-08-01
 *   (must NOT count — string comparison on YYYY-MM, no timezone drift)
 */
function seedNastyJuly(): void {
  // income: 250_000 + 4_550 - 30_000 = 224_550
  insertTx({ date: "2026-07-01", cents: 250_000, category: "Gehalt/Minijob" }); // 1st: in
  insertTx({ date: "2026-07-31", cents: 4_550, category: "Nachhilfe" }); // 31st: in
  insertTx({ date: "2026-07-15", cents: -30_000, category: "Gehalt/Minijob" }); // Storno
  // expense: -80_000 - 12_345 + 2_000 = -90_345
  insertTx({ date: "2026-07-01", cents: -80_000, category: "Miete/Wohnen" });
  insertTx({ date: "2026-07-14", cents: -12_345, category: "Lebensmittel" });
  insertTx({ date: "2026-07-16", cents: 2_000, category: "Lebensmittel" }); // refund
  // transfer: -50_000 + 15_000 = -35_000
  insertTx({ date: "2026-07-20", cents: -50_000, category: "Sparen/Depot" });
  insertTx({ date: "2026-07-22", cents: 15_000, category: "Sparen/Depot" }); // back-transfer
  // uncategorized: -999 + 5 = -994
  insertTx({ date: "2026-07-31", cents: -999, category: null });
  insertTx({ date: "2026-07-03", cents: 5, category: null });
  // boundary noise — adjacent days outside the month, must never leak in
  insertTx({ date: "2026-06-30", cents: 777_777, category: "Gehalt/Minijob" });
  insertTx({ date: "2026-08-01", cents: -777_777, category: "Miete/Wohnen" });
}

describe("QA /api/summary/month — adversarial month", () => {
  it("hand-computed totals with Storno, refund, two-way transfers and mixed-sign uncategorized", async () => {
    seedNastyJuly();
    const { status, body } = await get("/api/summary/month?month=2026-07");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      month: "2026-07",
      income_cents: 224_550, //  250_000 + 4_550 - 30_000
      expense_cents: -90_345, // -80_000 - 12_345 + 2_000
      transfer_cents: -35_000, // -50_000 + 15_000 (NOT in saldo)
      uncategorized_cents: -994, // -999 + 5 (in NO kind sum)
      uncategorized_count: 2,
      saldo_cents: 134_205, // 224_550 + (-90_345); transfers/uncategorized excluded
    });
    // exact ratio, single float division: 134_205 / 224_550
    expect(body.savings_rate).toBe(134_205 / 224_550);
  });

  it("counts the 1st and the 31st, excludes 30.06. and 01.08. (string month filter)", async () => {
    insertTx({ date: "2026-07-01", cents: 10_000, category: "Nachhilfe" }); // in
    insertTx({ date: "2026-07-31", cents: 1_000, category: "Nachhilfe" }); // in
    insertTx({ date: "2026-06-30", cents: 100_000, category: "Nachhilfe" }); // out
    insertTx({ date: "2026-08-01", cents: 100_000, category: "Nachhilfe" }); // out

    const { body } = await get("/api/summary/month?month=2026-07");
    expect(body.income_cents).toBe(11_000); // 10_000 + 1_000, neighbours excluded
    const nachhilfe = body.byCategory.find(
      (e: { name: string }) => e.name === "Nachhilfe"
    );
    expect(nachhilfe).toMatchObject({ sumCents: 11_000, count: 2 });
  });

  it("invariant: sum(byCategory.sumCents) === income + expense + transfer + uncategorized", async () => {
    seedNastyJuly();
    const { body } = await get("/api/summary/month?month=2026-07");
    const byCatSum = (body.byCategory as Array<{ sumCents: number }>).reduce(
      (acc, e) => acc + e.sumCents,
      0
    );
    expect(byCatSum).toBe(
      body.income_cents +
        body.expense_cents +
        body.transfer_cents +
        body.uncategorized_cents
    );
    // and no booking lost or double-counted: 10 in-month rows total
    const byCatCount = (body.byCategory as Array<{ count: number }>).reduce(
      (acc, e) => acc + e.count,
      0
    );
    expect(byCatCount).toBe(10);
  });
});

describe("QA /api/summary/categories — multi-month series", () => {
  it("fills gaps with zeros and assigns boundary bookings to the right month", async () => {
    // Lebensmittel in 2026-05 and 2026-07 (on the month edges), gap in 06;
    // range 2026-04..2026-08 adds empty edge months on both sides.
    insertTx({ date: "2026-05-01", cents: -20_000, category: "Lebensmittel" });
    insertTx({ date: "2026-05-31", cents: -5_000, category: "Lebensmittel" });
    insertTx({ date: "2026-07-31", cents: -7_500, category: "Lebensmittel" });
    // other kinds/categories in the same range must not bleed into the series
    insertTx({ date: "2026-06-15", cents: 300_000, category: "Gehalt/Minijob" }); // income
    insertTx({ date: "2026-06-16", cents: -1_234, category: null }); // uncategorized

    const { status, body } = await get(
      "/api/summary/categories?from=2026-04&to=2026-08"
    );
    expect(status).toBe(200);
    expect(body).toEqual([
      {
        categoryId: categoryId("Lebensmittel"),
        name: "Lebensmittel",
        kind: "expense",
        months: [
          { month: "2026-04", sumCents: 0 },
          { month: "2026-05", sumCents: -25_000 }, // -20_000 - 5_000
          { month: "2026-06", sumCents: 0 },
          { month: "2026-07", sumCents: -7_500 },
          { month: "2026-08", sumCents: 0 },
        ],
      },
    ]);
  });
});

describe("QA /api/summary/months — year rollover", () => {
  it("Dez -> Jan: silvester/new-year bookings land in their own months", async () => {
    insertTx({ date: "2026-12-01", cents: 200_000, category: "Gehalt/Minijob" });
    insertTx({ date: "2026-12-31", cents: -30_000, category: "Freizeit" }); // Silvester: Dez
    insertTx({ date: "2027-01-01", cents: -80_000, category: "Miete/Wohnen" }); // Neujahr: Jan
    insertTx({ date: "2027-01-15", cents: 200_000, category: "Gehalt/Minijob" });
    // outside the range on both sides — must not appear
    insertTx({ date: "2026-11-30", cents: -999_999, category: "Freizeit" });
    insertTx({ date: "2027-02-01", cents: 999_999, category: "Nachhilfe" });

    const { status, body } = await get(
      "/api/summary/months?from=2026-12&to=2027-01"
    );
    expect(status).toBe(200);
    expect(body).toEqual([
      { month: "2026-12", income_cents: 200_000, expense_cents: -30_000, saldo_cents: 170_000 },
      { month: "2027-01", income_cents: 200_000, expense_cents: -80_000, saldo_cents: 120_000 },
    ]);
  });
});
