import { describe, expect, it } from "vitest";
import { HeaderNotFoundError, importCsv } from "../src/import/service";
import { getPreset, type ImportPreset } from "../src/import/presets";
import { importHash } from "../src/lib/hash";
import { createTestDb, fixture } from "./helpers";

const generic = getPreset("generic") as ImportPreset;

describe("importHash", () => {
  it("is stable and normalizes trim/null", () => {
    const a = importHash("2026-06-10", -2500, "Benzin", "Tankstelle Nord");
    const b = importHash("2026-06-10", -2500, "  Benzin ", " Tankstelle Nord  ");
    const c = importHash("2026-06-10", -2500, null, "Tankstelle Nord");
    const d = importHash("2026-06-10", -2500, "", "Tankstelle Nord");
    expect(a).toBe(b);
    expect(c).toBe(d);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes when any component changes", () => {
    const base = importHash("2026-06-10", -2500, "Benzin", "Tankstelle");
    expect(importHash("2026-06-11", -2500, "Benzin", "Tankstelle")).not.toBe(base);
    expect(importHash("2026-06-10", -2501, "Benzin", "Tankstelle")).not.toBe(base);
    expect(importHash("2026-06-10", -2500, "Diesel", "Tankstelle")).not.toBe(base);
    expect(importHash("2026-06-10", -2500, "Benzin", "Aral")).not.toBe(base);
  });

  it("escapes '|' in field content — no cross-field collisions", () => {
    // without escaping both would hash the payload "…|a|b|c|…"
    const x = importHash("2026-06-10", -2500, "a", "b|c");
    const y = importHash("2026-06-10", -2500, "a|b", "c");
    expect(x).not.toBe(y);
    // the escape character itself is escaped, so "a\" + "|b" ≠ "a" + "\|b"
    const p = importHash("2026-06-10", -2500, "a\\", "|b");
    const q = importHash("2026-06-10", -2500, "a", "\\|b");
    expect(p).not.toBe(q);
  });

  it("distinguishes occurrences of otherwise identical bookings", () => {
    const first = importHash("2026-06-10", -2500, "Benzin", "Tankstelle", 1);
    const second = importHash("2026-06-10", -2500, "Benzin", "Tankstelle", 2);
    expect(second).not.toBe(first);
    // occurrence defaults to 1
    expect(importHash("2026-06-10", -2500, "Benzin", "Tankstelle")).toBe(first);
  });
});

describe("importCsv", () => {
  it("keeps exact in-file duplicates as real bookings, dedups them across imports", () => {
    const db = createTestDb();
    const args = {
      buffer: fixture("duplikate.csv"), // the same card payment twice on the same day
      preset: generic,
      accountId: 1,
      sourceFile: "duplikate.csv",
    };
    // in-file exact duplicates are real bookings (occurrence counter)
    const first = importCsv(db, args);
    expect(first.imported).toBe(2);
    expect(first.duplicates).toBe(0);
    expect(first.errors).toEqual([]);

    // re-importing the same file stays idempotent
    const second = importCsv(db, args);
    expect(second.imported).toBe(0);
    expect(second.duplicates).toBe(2);

    const count = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
    expect(count.n).toBe(2);
  });

  it("re-importing the same file is idempotent", () => {
    const db = createTestDb();
    const args = {
      buffer: fixture("negative-betraege.csv"),
      preset: generic,
      accountId: 1,
      sourceFile: "negative-betraege.csv",
    };
    const first = importCsv(db, args);
    expect(first.imported).toBe(3);
    expect(first.duplicates).toBe(0);

    const second = importCsv(db, args);
    expect(second.imported).toBe(0);
    expect(second.duplicates).toBe(3);

    const count = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
    expect(count.n).toBe(3);
  });

  it("does NOT dedup near-duplicates: same amount/counterparty/purpose, different day", () => {
    const db = createTestDb();
    const args = {
      buffer: fixture("fast-duplikate.csv"), // same coffee, three different days
      preset: generic,
      accountId: 1,
      sourceFile: "fast-duplikate.csv",
    };
    const first = importCsv(db, args);
    expect(first.imported).toBe(3);
    expect(first.duplicates).toBe(0);
    expect(first.errors).toEqual([]);

    const dates = db
      .prepare("SELECT booking_date FROM transactions ORDER BY booking_date")
      .all() as Array<{ booking_date: string }>;
    expect(dates.map((r) => r.booking_date)).toEqual(["2026-06-10", "2026-06-11", "2026-06-12"]);

    // re-import stays idempotent — dedup catches all three across imports
    const second = importCsv(db, args);
    expect(second.imported).toBe(0);
    expect(second.duplicates).toBe(3);
  });

  it("dedup is scoped per account: the same file imports fully on a second account", () => {
    const db = createTestDb();
    db.prepare("INSERT INTO accounts (name, type) VALUES ('Zweitkonto', 'giro')").run();
    const base = { buffer: fixture("negative-betraege.csv"), preset: generic, sourceFile: "n.csv" };

    expect(importCsv(db, { ...base, accountId: 1 }).imported).toBe(3);
    const second = importCsv(db, { ...base, accountId: 2 });
    expect(second.imported).toBe(3);
    expect(second.duplicates).toBe(0);

    const count = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
    expect(count.n).toBe(6);
  });

  it("throws HeaderNotFoundError instead of silently importing nothing", () => {
    const db = createTestDb();
    const buffer = new TextEncoder().encode("foo;bar\n1;2\n");
    expect(() =>
      importCsv(db, { buffer, preset: generic, accountId: 1, sourceFile: "x.csv" })
    ).toThrow(HeaderNotFoundError);
    const count = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
    expect(count.n).toBe(0);
  });

  it("stores ISO dates and integer cents", () => {
    const db = createTestDb();
    importCsv(db, {
      buffer: fixture("tausenderpunkte.csv"),
      preset: generic,
      accountId: 1,
      sourceFile: "t.csv",
    });
    const rows = db
      .prepare("SELECT booking_date, amount_cents, currency FROM transactions ORDER BY id")
      .all() as Array<{ booking_date: string; amount_cents: number; currency: string }>;
    expect(rows[0]).toEqual({ booking_date: "2026-03-15", amount_cents: 123456, currency: "EUR" });
    expect(rows.every((r) => Number.isInteger(r.amount_cents))).toBe(true);
  });

  it("reports broken rows in errors[] but imports the good ones", () => {
    const db = createTestDb();
    const summary = importCsv(db, {
      buffer: fixture("kaputte-zeilen.csv"),
      preset: generic,
      accountId: 1,
      sourceFile: "kaputt.csv",
    });
    expect(summary.imported).toBe(2);
    expect(summary.errors).toHaveLength(3);
  });

  it("applies active rules at import time and counts categorization", () => {
    const db = createTestDb();
    const cat = db.prepare("SELECT id FROM categories WHERE name = 'Lebensmittel'").get() as {
      id: number;
    };
    db.prepare(
      "INSERT INTO rules (priority, field, pattern, category_id) VALUES (0, 'counterparty', 'REWE', ?)"
    ).run(cat.id);

    const summary = importCsv(db, {
      buffer: fixture("negative-betraege.csv"),
      preset: generic,
      accountId: 1,
      sourceFile: "n.csv",
    });
    expect(summary.imported).toBe(3);
    expect(summary.autoCategorized).toBe(1); // REWE Markt
    expect(summary.uncategorized).toBe(2);
    const rewe = db
      .prepare("SELECT category_id FROM transactions WHERE counterparty = 'REWE Markt'")
      .get() as { category_id: number };
    expect(rewe.category_id).toBe(cat.id);
  });
});
