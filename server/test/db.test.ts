import { describe, expect, it } from "vitest";
import { migrate, openDb } from "../src/db";

describe("migrations", () => {
  it("applies all migrations once and is idempotent on re-run", () => {
    const db = openDb(":memory:");
    const first = migrate(db);
    expect(first.length).toBeGreaterThanOrEqual(2);
    const second = migrate(db);
    expect(second).toEqual([]);
  });

  it("seeds default categories and the default account", () => {
    const db = openDb(":memory:");
    migrate(db);
    const categories = db.prepare("SELECT name, kind FROM categories ORDER BY name").all() as Array<{
      name: string;
      kind: string;
    }>;
    const byKind = (kind: string) => categories.filter((c) => c.kind === kind).map((c) => c.name);
    expect(byKind("expense").sort()).toEqual(
      ["Abos", "Freizeit", "Lebensmittel", "Miete/Wohnen", "Mobilität", "Sonstiges"].sort()
    );
    expect(byKind("income").sort()).toEqual(["Gehalt/Minijob", "Nachhilfe"].sort());
    expect(byKind("transfer")).toEqual(["Sparen/Depot"]);

    const account = db.prepare("SELECT name, type FROM accounts").get();
    expect(account).toEqual({ name: "Girokonto", type: "giro" });
  });

  it("enforces foreign keys and the per-account unique import_hash", () => {
    const db = openDb(":memory:");
    migrate(db);
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(() =>
      db
        .prepare(
          "INSERT INTO transactions (account_id, booking_date, amount_cents, import_hash) VALUES (999, '2026-01-01', 1, 'x')"
        )
        .run()
    ).toThrow(/FOREIGN KEY/);

    db.prepare("INSERT INTO accounts (name, type) VALUES ('Zweitkonto', 'giro')").run();
    const insert = db.prepare(
      "INSERT INTO transactions (account_id, booking_date, amount_cents, import_hash) VALUES (?, '2026-01-01', 1, 'samehash')"
    );
    insert.run(1);
    expect(() => insert.run(1)).toThrow(/UNIQUE/);
    // dedup is scoped per account: same hash on another account is allowed
    expect(() => insert.run(2)).not.toThrow();
  });
});
