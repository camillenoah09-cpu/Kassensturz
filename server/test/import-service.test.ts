import { describe, expect, it } from "vitest";
import { importCsv } from "../src/import/service";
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
});

describe("importCsv", () => {
  it("imports rows and skips in-file duplicates", () => {
    const db = createTestDb();
    const summary = importCsv(db, {
      buffer: fixture("duplikate.csv"),
      preset: generic,
      accountId: 1,
      sourceFile: "duplikate.csv",
    });
    expect(summary.imported).toBe(2);
    expect(summary.duplicates).toBe(1);
    expect(summary.errors).toEqual([]);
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
