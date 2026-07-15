import { beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createApp } from "../src/app";
import { createTestDb } from "./helpers";

let db: Database;
let app: Hono;
let hashCounter = 0;

beforeEach(() => {
  db = createTestDb();
  app = createApp(db);
  hashCounter = 0;
});

/** Look up a seeded category id by name. */
function categoryId(name: string): number {
  const row = db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as
    | { id: number }
    | undefined;
  if (!row) throw new Error(`Testkategorie fehlt: ${name}`);
  return row.id;
}

/** Insert a transaction directly (unique fake hash — dedup is not under test here). */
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
  ).run(opts.accountId ?? 1, opts.date, opts.cents, catId, `test-hash-${hashCounter++}`);
}

async function get(path: string): Promise<{ status: number; body: any }> {
  const res = await app.request(path);
  return { status: res.status, body: await res.json() };
}

/** A July 2026 with all four flavours: income, expense, transfer, uncategorized. */
function seedJuly(): void {
  insertTx({ date: "2026-07-01", cents: 250_000, category: "Gehalt/Minijob" }); // income
  insertTx({ date: "2026-07-15", cents: 50_000, category: "Nachhilfe" }); // income
  insertTx({ date: "2026-07-02", cents: -80_000, category: "Miete/Wohnen" }); // expense
  insertTx({ date: "2026-07-10", cents: -30_000, category: "Lebensmittel" }); // expense
  insertTx({ date: "2026-07-11", cents: -15_100, category: "Lebensmittel" }); // expense
  insertTx({ date: "2026-07-20", cents: -120_000, category: "Sparen/Depot" }); // transfer
  insertTx({ date: "2026-07-21", cents: -999, category: null }); // uncategorized
  insertTx({ date: "2026-07-22", cents: 500, category: null }); // uncategorized
}

describe("GET /api/summary/month", () => {
  it("sums per kind, excludes transfers and uncategorized from saldo/savings_rate", async () => {
    seedJuly();
    const { status, body } = await get("/api/summary/month?month=2026-07");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      month: "2026-07",
      income_cents: 300_000,
      expense_cents: -125_100, // negative sum by convention (docs/api.md)
      transfer_cents: -120_000, // reported, but NOT part of saldo
      uncategorized_cents: -499, // -999 + 500, NOT part of any kind sum
      uncategorized_count: 2,
      saldo_cents: 174_900, // income + expense only
    });
    // savings_rate = saldo/income as the single final division: 174900/300000
    expect(body.savings_rate).toBeCloseTo(0.583, 10);
    expect(body.savings_rate).toBe(174_900 / 300_000);
  });

  it("returns byCategory sorted by |sumCents| desc with an uncategorized entry", async () => {
    seedJuly();
    const { body } = await get("/api/summary/month?month=2026-07");
    const byCategory = body.byCategory as Array<{
      categoryId: number | null;
      name: string;
      kind: string | null;
      sumCents: number;
      count: number;
    }>;
    expect(byCategory.map((e) => e.name)).toEqual([
      "Gehalt/Minijob",
      "Sparen/Depot",
      "Miete/Wohnen",
      "Nachhilfe",
      "Lebensmittel",
      "Unkategorisiert",
    ]);
    const abs = byCategory.map((e) => Math.abs(e.sumCents));
    expect([...abs].sort((a, b) => b - a)).toEqual(abs);

    const lebensmittel = byCategory.find((e) => e.name === "Lebensmittel");
    expect(lebensmittel).toMatchObject({ kind: "expense", sumCents: -45_100, count: 2 });
    const uncat = byCategory.find((e) => e.categoryId === null);
    expect(uncat).toMatchObject({ name: "Unkategorisiert", kind: null, sumCents: -499, count: 2 });
    // only categories with bookings in the month appear
    expect(byCategory.find((e) => e.name === "Abos")).toBeUndefined();
  });

  it("returns all zeros, empty byCategory and savings_rate null for an empty month", async () => {
    seedJuly(); // other month has data — must not leak in
    const { status, body } = await get("/api/summary/month?month=2026-01");
    expect(status).toBe(200);
    expect(body).toEqual({
      month: "2026-01",
      income_cents: 0,
      expense_cents: 0,
      transfer_cents: 0,
      uncategorized_cents: 0,
      uncategorized_count: 0,
      saldo_cents: 0,
      savings_rate: null,
      byCategory: [],
    });
  });

  it("returns savings_rate null when income is 0 but expenses exist", async () => {
    insertTx({ date: "2026-07-05", cents: -12_345, category: "Freizeit" });
    const { body } = await get("/api/summary/month?month=2026-07");
    expect(body.income_cents).toBe(0);
    expect(body.saldo_cents).toBe(-12_345);
    expect(body.savings_rate).toBeNull();
  });

  it("returns savings_rate null when income is NEGATIVE (Storno month), not just 0", async () => {
    // a salary reversal makes the income sum negative — a signed ratio would
    // mislead, so the API must return null (guards against a `=== 0` refactor)
    insertTx({ date: "2026-07-03", cents: -25_000, category: "Gehalt/Minijob" });
    insertTx({ date: "2026-07-10", cents: -5_000, category: "Lebensmittel" });
    const { body } = await get("/api/summary/month?month=2026-07");
    expect(body.income_cents).toBe(-25_000);
    expect(body.savings_rate).toBeNull();
  });

  it("returns the zero shape (200, not 404) for an unknown numeric accountId", async () => {
    seedJuly(); // data exists on account 1 — must not leak in
    const { status, body } = await get("/api/summary/month?month=2026-07&accountId=999");
    expect(status).toBe(200);
    expect(body).toEqual({
      month: "2026-07",
      income_cents: 0,
      expense_cents: 0,
      transfer_cents: 0,
      uncategorized_cents: 0,
      uncategorized_count: 0,
      saldo_cents: 0,
      savings_rate: null,
      byCategory: [],
    });
  });

  it("filters by accountId", async () => {
    db.prepare("INSERT INTO accounts (name, type) VALUES ('Zweitkonto', 'giro')").run();
    insertTx({ date: "2026-07-01", cents: 100_000, category: "Gehalt/Minijob", accountId: 1 });
    insertTx({ date: "2026-07-01", cents: 77_700, category: "Gehalt/Minijob", accountId: 2 });

    const acc2 = await get("/api/summary/month?month=2026-07&accountId=2");
    expect(acc2.body.income_cents).toBe(77_700);
    const all = await get("/api/summary/month?month=2026-07");
    expect(all.body.income_cents).toBe(177_700);

    const bad = await get("/api/summary/month?month=2026-07&accountId=abc");
    expect(bad.status).toBe(400);
  });

  it("rejects missing or malformed month with 400", async () => {
    expect((await get("/api/summary/month")).status).toBe(400);
    expect((await get("/api/summary/month?month=07.2026")).status).toBe(400);
    expect((await get("/api/summary/month?month=2026-13")).status).toBe(400);
    expect((await get("/api/summary/month?month=2026-7")).status).toBe(400);
  });
});

describe("GET /api/summary/months", () => {
  it("returns per-month totals with zero-filled gaps across a year boundary", async () => {
    insertTx({ date: "2026-11-05", cents: 200_000, category: "Gehalt/Minijob" });
    insertTx({ date: "2026-11-06", cents: -50_000, category: "Miete/Wohnen" });
    insertTx({ date: "2026-11-07", cents: -70_000, category: "Sparen/Depot" }); // transfer -> excluded
    insertTx({ date: "2026-11-08", cents: -333, category: null }); // uncategorized -> excluded
    // 2026-12: empty gap
    insertTx({ date: "2027-01-10", cents: -10_000, category: "Freizeit" });

    const { status, body } = await get("/api/summary/months?from=2026-11&to=2027-01");
    expect(status).toBe(200);
    expect(body).toEqual([
      { month: "2026-11", income_cents: 200_000, expense_cents: -50_000, saldo_cents: 150_000 },
      { month: "2026-12", income_cents: 0, expense_cents: 0, saldo_cents: 0 },
      { month: "2027-01", income_cents: 0, expense_cents: -10_000, saldo_cents: -10_000 },
    ]);
  });

  it("filters by accountId", async () => {
    db.prepare("INSERT INTO accounts (name, type) VALUES ('Zweitkonto', 'giro')").run();
    insertTx({ date: "2026-07-01", cents: -1_000, category: "Abos", accountId: 1 });
    insertTx({ date: "2026-07-01", cents: -2_000, category: "Abos", accountId: 2 });
    const { body } = await get("/api/summary/months?from=2026-07&to=2026-07&accountId=2");
    expect(body).toEqual([
      { month: "2026-07", income_cents: 0, expense_cents: -2_000, saldo_cents: -2_000 },
    ]);
  });

  it("validates month format, order and the 36-month cap", async () => {
    expect((await get("/api/summary/months?from=2026-1&to=2026-12")).status).toBe(400);
    expect((await get("/api/summary/months?from=2026-01")).status).toBe(400);
    expect((await get("/api/summary/months?from=2026-08&to=2026-07")).status).toBe(400);
    // exactly 36 months is fine, 37 is not
    expect((await get("/api/summary/months?from=2024-01&to=2026-12")).status).toBe(200);
    expect((await get("/api/summary/months?from=2024-01&to=2027-01")).status).toBe(400);
  });
});

describe("GET /api/summary/categories", () => {
  it("returns one gap-filled series per category, default kind=expense", async () => {
    insertTx({ date: "2026-05-02", cents: -80_000, category: "Miete/Wohnen" });
    insertTx({ date: "2026-07-02", cents: -80_000, category: "Miete/Wohnen" });
    insertTx({ date: "2026-07-10", cents: -20_000, category: "Lebensmittel" });
    insertTx({ date: "2026-07-01", cents: 300_000, category: "Gehalt/Minijob" }); // income -> excluded
    insertTx({ date: "2026-07-20", cents: -50_000, category: "Sparen/Depot" }); // transfer -> excluded
    insertTx({ date: "2026-07-21", cents: -777, category: null }); // uncategorized -> excluded

    const { status, body } = await get("/api/summary/categories?from=2026-05&to=2026-07");
    expect(status).toBe(200);
    expect(body).toEqual([
      {
        categoryId: categoryId("Miete/Wohnen"),
        name: "Miete/Wohnen",
        kind: "expense",
        months: [
          { month: "2026-05", sumCents: -80_000 },
          { month: "2026-06", sumCents: 0 },
          { month: "2026-07", sumCents: -80_000 },
        ],
      },
      {
        categoryId: categoryId("Lebensmittel"),
        name: "Lebensmittel",
        kind: "expense",
        months: [
          { month: "2026-05", sumCents: 0 },
          { month: "2026-06", sumCents: 0 },
          { month: "2026-07", sumCents: -20_000 },
        ],
      },
    ]);
  });

  it("supports kind=income and kind=transfer, rejects unknown kinds", async () => {
    insertTx({ date: "2026-07-01", cents: 300_000, category: "Gehalt/Minijob" });
    insertTx({ date: "2026-07-20", cents: -50_000, category: "Sparen/Depot" });

    const income = await get("/api/summary/categories?from=2026-07&to=2026-07&kind=income");
    expect(income.body).toHaveLength(1);
    expect(income.body[0]).toMatchObject({ name: "Gehalt/Minijob", kind: "income" });

    const transfer = await get("/api/summary/categories?from=2026-07&to=2026-07&kind=transfer");
    expect(transfer.body[0]).toMatchObject({ name: "Sparen/Depot", kind: "transfer" });
    expect(transfer.body[0].months).toEqual([{ month: "2026-07", sumCents: -50_000 }]);

    expect((await get("/api/summary/categories?from=2026-07&to=2026-07&kind=nope")).status).toBe(400);
  });

  it("returns an empty array when nothing matches and validates the range", async () => {
    const empty = await get("/api/summary/categories?from=2026-01&to=2026-02");
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual([]);

    expect((await get("/api/summary/categories?from=2026-08&to=2026-07")).status).toBe(400);
    expect((await get("/api/summary/categories?from=2024-01&to=2027-01")).status).toBe(400);
    expect((await get("/api/summary/categories?from=x&to=2026-07")).status).toBe(400);
  });

  it("filters by accountId", async () => {
    db.prepare("INSERT INTO accounts (name, type) VALUES ('Zweitkonto', 'giro')").run();
    insertTx({ date: "2026-07-01", cents: -1_000, category: "Abos", accountId: 1 });
    insertTx({ date: "2026-07-01", cents: -2_000, category: "Freizeit", accountId: 2 });
    const { body } = await get("/api/summary/categories?from=2026-07&to=2026-07&accountId=2");
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ name: "Freizeit" });
  });

  it("returns [] (200, not 404) for an unknown numeric accountId", async () => {
    insertTx({ date: "2026-07-01", cents: -1_000, category: "Abos" }); // account 1 — must not leak in
    const { status, body } = await get("/api/summary/categories?from=2026-07&to=2026-07&accountId=999");
    expect(status).toBe(200);
    expect(body).toEqual([]);
  });
});

describe("GET /api/summary/year", () => {
  it("returns 12 zero-filled months plus year totals and savings_rate", async () => {
    insertTx({ date: "2026-03-01", cents: 250_000, category: "Gehalt/Minijob" });
    insertTx({ date: "2026-03-05", cents: -100_000, category: "Miete/Wohnen" });
    insertTx({ date: "2026-09-01", cents: 250_000, category: "Gehalt/Minijob" });
    insertTx({ date: "2026-09-20", cents: -150_000, category: "Sparen/Depot" }); // transfer -> excluded
    insertTx({ date: "2026-09-21", cents: -444, category: null }); // uncategorized -> excluded
    insertTx({ date: "2025-12-31", cents: -999_999, category: "Freizeit" }); // other year -> excluded

    const { status, body } = await get("/api/summary/year?year=2026");
    expect(status).toBe(200);
    expect(body.year).toBe("2026");
    expect(body.months).toHaveLength(12);
    expect(body.months.map((m: { month: string }) => m.month)).toEqual(
      ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map(
        (m) => `2026-${m}`
      )
    );
    expect(body.months[2]).toEqual({
      month: "2026-03",
      income_cents: 250_000,
      expense_cents: -100_000,
      saldo_cents: 150_000,
    });
    expect(body.months[0]).toEqual({
      month: "2026-01",
      income_cents: 0,
      expense_cents: 0,
      saldo_cents: 0,
    });
    expect(body).toMatchObject({
      income_cents: 500_000,
      expense_cents: -100_000,
      saldo_cents: 400_000,
    });
    expect(body.savings_rate).toBe(400_000 / 500_000);
  });

  it("returns zeros and savings_rate null for an empty year", async () => {
    const { status, body } = await get("/api/summary/year?year=2020");
    expect(status).toBe(200);
    expect(body.months).toHaveLength(12);
    expect(body).toMatchObject({
      income_cents: 0,
      expense_cents: 0,
      saldo_cents: 0,
      savings_rate: null,
    });
  });

  it("filters by accountId and validates year", async () => {
    db.prepare("INSERT INTO accounts (name, type) VALUES ('Zweitkonto', 'giro')").run();
    insertTx({ date: "2026-07-01", cents: 100_000, category: "Nachhilfe", accountId: 2 });
    const { body } = await get("/api/summary/year?year=2026&accountId=1");
    expect(body.income_cents).toBe(0);

    expect((await get("/api/summary/year")).status).toBe(400);
    expect((await get("/api/summary/year?year=26")).status).toBe(400);
    expect((await get("/api/summary/year?year=2026-07")).status).toBe(400);
  });
});
