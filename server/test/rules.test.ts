import { describe, expect, it } from "vitest";
import { applyRulesToUncategorized, categorize, type Rule } from "../src/rules/engine";
import { createTestDb } from "./helpers";

const rule = (partial: Partial<Rule> & Pick<Rule, "id" | "pattern" | "category_id">): Rule => ({
  priority: 0,
  field: "both",
  active: 1,
  ...partial,
});

describe("categorize", () => {
  it("matches case-insensitive substrings", () => {
    const rules = [rule({ id: 1, pattern: "rewe", category_id: 10, field: "counterparty" })];
    expect(categorize({ counterparty: "REWE Markt GmbH", purpose: null }, rules)).toBe(10);
    expect(categorize({ counterparty: "Edeka", purpose: null }, rules)).toBeNull();
  });

  it("respects the field selector", () => {
    const rules = [rule({ id: 1, pattern: "miete", category_id: 5, field: "purpose" })];
    expect(categorize({ counterparty: "Miete AG", purpose: "Rechnung" }, rules)).toBeNull();
    expect(categorize({ counterparty: "Hausverwaltung", purpose: "Miete Juli" }, rules)).toBe(5);
  });

  it("'both' matches either field", () => {
    const rules = [rule({ id: 1, pattern: "spotify", category_id: 7, field: "both" })];
    expect(categorize({ counterparty: "Spotify AB", purpose: "" }, rules)).toBe(7);
    expect(categorize({ counterparty: "", purpose: "SPOTIFY Premium" }, rules)).toBe(7);
  });

  it("higher priority wins; ties broken by lower id (first match wins)", () => {
    const rules = [
      rule({ id: 1, pattern: "rewe", category_id: 10, priority: 0 }),
      rule({ id: 2, pattern: "rewe", category_id: 20, priority: 5 }),
      rule({ id: 3, pattern: "rewe", category_id: 30, priority: 5 }),
    ];
    expect(categorize({ counterparty: "REWE", purpose: null }, rules)).toBe(20);
  });

  it("skips inactive rules", () => {
    const rules = [
      rule({ id: 1, pattern: "rewe", category_id: 10, active: 0 }),
      rule({ id: 2, pattern: "rewe", category_id: 20 }),
    ];
    expect(categorize({ counterparty: "REWE", purpose: null }, rules)).toBe(20);
  });

  it("supports /regex/ patterns, case-insensitive", () => {
    const rules = [rule({ id: 1, pattern: "/^db (vertrieb|fernverkehr)/", category_id: 3, field: "counterparty" })];
    expect(categorize({ counterparty: "DB Vertrieb GmbH", purpose: null }, rules)).toBe(3);
    expect(categorize({ counterparty: "ADAC DB Vertrieb", purpose: null }, rules)).toBeNull();
  });

  it("never crashes on invalid regex — the rule is skipped", () => {
    const rules = [
      rule({ id: 1, pattern: "/([invalid/", category_id: 3, priority: 9 }),
      rule({ id: 2, pattern: "rewe", category_id: 10 }),
    ];
    expect(categorize({ counterparty: "REWE", purpose: null }, rules)).toBe(10);
  });

  it("treats a lone '/' or '//' as a normal substring, and empty patterns never match", () => {
    expect(categorize({ counterparty: "A/B", purpose: null }, [rule({ id: 1, pattern: "/", category_id: 1 })])).toBe(1);
    expect(categorize({ counterparty: "x", purpose: "y" }, [rule({ id: 1, pattern: "", category_id: 1 })])).toBeNull();
  });

  it("handles null fields", () => {
    const rules = [rule({ id: 1, pattern: "x", category_id: 1 })];
    expect(categorize({ counterparty: null, purpose: null }, rules)).toBeNull();
  });
});

describe("applyRulesToUncategorized", () => {
  it("categorizes only uncategorized transactions and returns the count", () => {
    const db = createTestDb();
    const lebensmittel = (db.prepare("SELECT id FROM categories WHERE name = 'Lebensmittel'").get() as { id: number }).id;
    const freizeit = (db.prepare("SELECT id FROM categories WHERE name = 'Freizeit'").get() as { id: number }).id;

    const insert = db.prepare(
      `INSERT INTO transactions (account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash)
       VALUES (1, ?, ?, ?, ?, ?, ?)`
    );
    insert.run("2026-07-01", -1000, "REWE Markt", "Einkauf", null, "h1");
    insert.run("2026-07-02", -2000, "REWE City", "Einkauf", freizeit, "h2"); // already categorized
    insert.run("2026-07-03", -3000, "Unbekannt", "???", null, "h3");

    db.prepare(
      "INSERT INTO rules (priority, field, pattern, category_id) VALUES (0, 'counterparty', 'rewe', ?)"
    ).run(lebensmittel);

    const applied = applyRulesToUncategorized(db);
    expect(applied).toBe(1);

    const rows = db
      .prepare("SELECT counterparty, category_id FROM transactions ORDER BY id")
      .all() as Array<{ counterparty: string; category_id: number | null }>;
    expect(rows[0]?.category_id).toBe(lebensmittel);
    expect(rows[1]?.category_id).toBe(freizeit); // untouched
    expect(rows[2]?.category_id).toBeNull();
  });

  it("returns 0 when there are no active rules", () => {
    const db = createTestDb();
    expect(applyRulesToUncategorized(db)).toBe(0);
  });
});
