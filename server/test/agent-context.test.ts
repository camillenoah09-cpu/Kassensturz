import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "better-sqlite3";
import { buildAgentContext } from "../src/agent/context";
import { createTestDb } from "./helpers";

/**
 * Two jobs here, and the second one is the important one.
 *
 * 1. The aggregates are right — every expectation hand-computed below, with
 *    the arithmetic spelled out. "The code says so" is not an oracle.
 * 2. THE PRIVACY INVARIANT: the serialized payload contains no purpose text,
 *    no IBAN, no account name. That is the whole promise of decisions.md
 *    2026-08-10, and it is the one property that must fail loudly if someone
 *    later adds a convenient field to the context builder.
 */

/** Distinctive markers: if any of these show up in the payload, we leaked. */
const SECRET_PURPOSE = "VERTRAGSNR-4711-GEHEIMNIS";
const SECRET_IBAN = "DE89370400440532013000";

let db: Database;

function categoryId(name: string): number {
  const row = db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as
    | { id: number }
    | undefined;
  if (!row) throw new Error(`Seed-Kategorie "${name}" fehlt`);
  return row.id;
}

let hashCounter = 0;
function addTx(
  date: string,
  amountCents: number,
  counterparty: string,
  category: string
): void {
  db.prepare(
    `INSERT INTO transactions
       (account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash)
     VALUES (1, ?, ?, ?, ?, ?, ?)`
  ).run(date, amountCents, counterparty, SECRET_PURPOSE, categoryId(category), `h${hashCounter++}`);
}

beforeEach(() => {
  db = createTestDb();

  // May and June: the two subscriptions only.
  addTx("2026-05-03", -999, "Spotify AB", "Abos");
  addTx("2026-05-04", -1299, "Netflix International", "Abos");
  addTx("2026-06-03", -999, "Spotify AB", "Abos");
  addTx("2026-06-04", -1299, "Netflix International", "Abos");

  // July: a full month. Spotify went from 9,99 to 11,99 — the price increase
  // the recurring detector exists for.
  addTx("2026-07-01", 210000, "Arbeitgeber GmbH", "Gehalt/Minijob");
  addTx("2026-07-02", -80000, `Vermieter ${SECRET_IBAN}`, "Miete/Wohnen");
  addTx("2026-07-03", -1199, "Spotify AB", "Abos");
  addTx("2026-07-04", -1299, "Netflix International", "Abos");
  addTx("2026-07-10", -52000, "REWE Markt", "Lebensmittel");
  addTx("2026-07-18", -29900, "MediaMarkt", "Freizeit");
});

describe("buildAgentContext — privacy boundary", () => {
  it("never carries a purpose into the payload", () => {
    const json = JSON.stringify(buildAgentContext(db, "2026-07"));
    expect(json).not.toContain(SECRET_PURPOSE);
    expect(json).not.toContain("VERTRAGSNR");
    // not even the field name — nothing should hint the model to ask for it
    expect(json).not.toContain("purpose");
  });

  it("never carries an IBAN, even when the bank wrote it into the counterparty", () => {
    const context = buildAgentContext(db, "2026-07");
    expect(JSON.stringify(context)).not.toContain(SECRET_IBAN);
    // the row survives, only the identifier is gone — the rent is still visible
    const rent = context.top_counterparties.find((c) => c.name.startsWith("Vermieter"));
    expect(rent?.name).toBe("Vermieter [IBAN]");
    expect(rent?.sum_cents).toBe(-80000);
  });

  it("carries no account name, iban column or booking day", () => {
    const json = JSON.stringify(buildAgentContext(db, "2026-07"));
    expect(json).not.toContain("Girokonto");
    expect(json).not.toContain("iban");
    // day granularity would show up as a full ISO date
    expect(json).not.toContain("2026-07-18");
  });

  it("states the boundary inside the payload", () => {
    const context = buildAgentContext(db, "2026-07");
    expect(context.privacy_note).toContain("Verwendungszwecke");
  });
});

describe("buildAgentContext — totals", () => {
  it("matches the hand-computed July numbers", () => {
    const { totals } = buildAgentContext(db, "2026-07");
    // income: only the salary
    expect(totals.income_cents).toBe(210000);
    // expenses: 1199 + 1299 + 52000 + 29900 + 80000 = 164398, all negative
    expect(totals.expense_cents).toBe(-164398);
    // saldo = 210000 - 164398 = 45602 -> 456,02 EUR left over
    expect(totals.saldo_cents).toBe(45602);
    expect(totals.transfer_cents).toBe(0);
    expect(totals.uncategorized_cents).toBe(0);
    expect(totals.uncategorized_count).toBe(0);
    // ratio, not money: 45602 / 210000
    expect(totals.savings_rate).toBeCloseTo(45602 / 210000, 10);
  });

  it("orders categories by absolute size, largest first", () => {
    const { categories } = buildAgentContext(db, "2026-07");
    expect(categories.map((c) => [c.name, c.sum_cents])).toEqual([
      ["Gehalt/Minijob", 210000],
      ["Miete/Wohnen", -80000],
      ["Lebensmittel", -52000],
      ["Freizeit", -29900],
      // Abos is one category with two bookings: 1199 + 1299 = 2498
      ["Abos", -2498],
    ]);
    expect(categories.find((c) => c.name === "Abos")?.count).toBe(2);
  });
});

describe("buildAgentContext — trend", () => {
  it("spans six months ending at the requested one, gaps filled with zeros", () => {
    const { trend } = buildAgentContext(db, "2026-07");
    expect(trend.map((t) => t.month)).toEqual([
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
    ]);
    // February has no bookings at all -> explicit zeros, not a missing entry
    expect(trend[0]).toEqual({
      month: "2026-02",
      income_cents: 0,
      expense_cents: 0,
      saldo_cents: 0,
    });
    // May: 999 + 1299 = 2298 out, nothing in
    expect(trend[3]).toEqual({
      month: "2026-05",
      income_cents: 0,
      expense_cents: -2298,
      saldo_cents: -2298,
    });
  });
});

describe("buildAgentContext — bookings without a counterparty", () => {
  // Found on Noah's real July 2026: 76 of 106 bookings have no counterparty
  // (VR-Bank credit-card rows). Bucketing them under a pseudo-name made that
  // bucket rank first AND qualify as a recurring contract of ~379 EUR/month —
  // a merchant that does not exist, crowding out the real ones.
  beforeEach(() => {
    addTx("2026-05-09", -3000, "", "Freizeit");
    addTx("2026-06-09", -3000, "", "Freizeit");
    addTx("2026-07-09", -3000, "", "Freizeit");
    addTx("2026-07-12", -1500, "   ", "Freizeit");
  });

  it("reports them as one aggregate, counted but never named", () => {
    const { unnamed_outflow } = buildAgentContext(db, "2026-07");
    // July only: 3000 + 1500 = 4500 cents across two bookings
    expect(unnamed_outflow).toEqual({ sum_cents: -4500, count: 2 });
  });

  it("keeps them out of the counterparty list", () => {
    const { top_counterparties } = buildAgentContext(db, "2026-07");
    expect(top_counterparties.some((c) => c.name.includes("Ohne"))).toBe(false);
    // the real merchants keep their places
    expect(top_counterparties[0]?.name).toBe("Vermieter [IBAN]");
  });

  it("never lets them qualify as a recurring contract", () => {
    // Three consecutive months would clear the 3-month bar if they were named.
    const { recurring } = buildAgentContext(db, "2026-07");
    expect(recurring.every((r) => r.name !== "Ohne Empfänger")).toBe(true);
    expect(recurring.map((r) => r.name)).toEqual(["Netflix International", "Spotify AB"]);
  });

  it("still counts them in the month totals", () => {
    // Excluding them from the NAMES must not hide the MONEY.
    const { totals } = buildAgentContext(db, "2026-07");
    // base July expense -164398, plus the two unnamed bookings -4500
    expect(totals.expense_cents).toBe(-168898);
  });
});

describe("buildAgentContext — counterparties", () => {
  it("lists July outflows, biggest first, and no income counterparty", () => {
    const { top_counterparties } = buildAgentContext(db, "2026-07");
    expect(top_counterparties.map((c) => [c.name, c.sum_cents])).toEqual([
      ["Vermieter [IBAN]", -80000],
      ["REWE Markt", -52000],
      ["MediaMarkt", -29900],
      ["Netflix International", -1299],
      ["Spotify AB", -1199],
    ]);
    // the employer is an inflow: deliberately never sent
    expect(top_counterparties.some((c) => c.name === "Arbeitgeber GmbH")).toBe(false);
  });
});

describe("buildAgentContext — recurring detection", () => {
  it("finds the two subscriptions and ignores the one-off purchases", () => {
    const { recurring } = buildAgentContext(db, "2026-07");
    // Netflix (-1299) sorts before Spotify (-999): ascending by typical amount
    expect(recurring.map((r) => r.name)).toEqual(["Netflix International", "Spotify AB"]);
    // REWE and MediaMarkt appear in one month only -> below the 3-month bar
    expect(recurring.some((r) => r.name === "REWE Markt")).toBe(false);
  });

  it("exposes a price increase as latest below typical", () => {
    const { recurring } = buildAgentContext(db, "2026-07");
    const spotify = recurring.find((r) => r.name === "Spotify AB");
    expect(spotify?.months_seen).toBe(3);
    // amounts -999, -999, -1199 -> median of the sorted [-1199, -999, -999] is -999
    expect(spotify?.typical_cents).toBe(-999);
    // July is more negative than typical: that IS the price increase
    expect(spotify?.latest_cents).toBe(-1199);
    expect(spotify?.first_month).toBe("2026-05");
    expect(spotify?.last_month).toBe("2026-07");
  });

  it("keeps a steady subscription steady", () => {
    const { recurring } = buildAgentContext(db, "2026-07");
    const netflix = recurring.find((r) => r.name === "Netflix International");
    expect(netflix?.typical_cents).toBe(-1299);
    expect(netflix?.latest_cents).toBe(-1299);
  });

  it("merges spellings that redact to the same name", () => {
    // Two raw counterparties that differ only in a customer number must not
    // look like two separate one-off charges.
    addTx("2026-05-20", -500, "FITNESS 111111", "Freizeit");
    addTx("2026-06-20", -500, "FITNESS 222222", "Freizeit");
    addTx("2026-07-20", -500, "FITNESS 333333", "Freizeit");
    const { recurring } = buildAgentContext(db, "2026-07");
    const gym = recurring.find((r) => r.name === "FITNESS [Nr]");
    expect(gym?.months_seen).toBe(3);
    expect(gym?.typical_cents).toBe(-500);
  });
});

describe("buildAgentContext — goals", () => {
  it("reproduces Noah's hand calculation: 1.200 EUR bis Juni = 100 EUR/Monat", () => {
    // The gate-3 yardstick from decisions.md 2026-07-17. The agent must see
    // exactly the rate the UI shows, or its advice contradicts the app.
    db.prepare("INSERT INTO goals (name, target_cents, target_date) VALUES (?, ?, ?)").run(
      "Notgroschen",
      120000,
      "2027-06-30"
    );
    const { goals } = buildAgentContext(db, "2026-07");
    expect(goals).toHaveLength(1);
    // Jul 2026 .. Jun 2027 inclusive = 12 open months, NOT 11
    expect(goals[0]?.months_remaining).toBe(12);
    // 120000 / 12 = 10000 cents = 100,00 EUR
    expect(goals[0]?.required_monthly_cents).toBe(10000);
    expect(goals[0]?.saved_cents).toBe(0);
    expect(goals[0]?.remaining_cents).toBe(120000);
  });

  it("counts an allocation once and leaves the rate stable", () => {
    // The invariant that made phase 3 correct: paying the required rate must
    // not move the required rate.
    const info = db
      .prepare("INSERT INTO goals (name, target_cents, target_date) VALUES (?, ?, ?)")
      .run("Notgroschen", 120000, "2027-06-30");
    db.prepare(
      "INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (?, ?, ?)"
    ).run(info.lastInsertRowid, "2026-07", 10000);

    const { goals } = buildAgentContext(db, "2026-07");
    // July leaves the window (11 left) and 10000 leaves the missing amount
    expect(goals[0]?.months_remaining).toBe(11);
    expect(goals[0]?.saved_cents).toBe(10000);
    // (120000 - 10000) / 11 = 10000 — unchanged, as promised
    expect(goals[0]?.required_monthly_cents).toBe(10000);
  });
});
