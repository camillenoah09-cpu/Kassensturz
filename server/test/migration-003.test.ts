import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Database } from "better-sqlite3";
import { MIGRATIONS_DIR, migrate, openDb } from "../src/db";

/**
 * Migration 003 is a table rebuild (accounts CHECK gains 'credit') and must
 * survive a database that already holds real data with FK references —
 * not just an empty one. These tests build 001+002 + data first, then
 * apply 003 on top, mirroring what happens to Noah's real DB on next start.
 */

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

/** Temp dir containing only the migrations matching `keep`. */
function stageMigrations(keep: (filename: string) => boolean): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kassensturz-mig-"));
  tempDirs.push(dir);
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"))) {
    if (keep(file)) copyFileSync(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
  }
  return dir;
}

/** 001+002 applied, plus accounts of every pre-003 type with FK-linked transactions. */
function dbWithDataAt002(): Database {
  const db = openDb(":memory:");
  const applied = migrate(db, stageMigrations((f) => f < "003"));
  expect(applied).toEqual(["001_init.sql", "002_seed.sql"]);

  db.prepare("INSERT INTO accounts (name, type) VALUES ('FNZ Depot', 'depot')").run();
  db.prepare("INSERT INTO accounts (name, type, iban) VALUES ('Bargeld', 'cash', NULL)").run();
  const cat = db.prepare("SELECT id FROM categories WHERE name = 'Lebensmittel'").get() as {
    id: number;
  };
  const insertTx = db.prepare(
    `INSERT INTO transactions (account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertTx.run(1, "2026-06-01", -4599, "REWE", "Einkauf Müsli & Käse", cat.id, "h1");
  insertTx.run(1, "2026-06-02", 120000, "Arbeitgeber", "Gehalt", null, "h2");
  insertTx.run(2, "2026-06-03", -50000, "FNZ", "Sparplan", null, "h3");
  insertTx.run(3, "2026-06-04", -1250, null, "Döner", cat.id, "h4");
  db.prepare(
    "INSERT INTO rules (field, pattern, category_id) VALUES ('counterparty', 'REWE', ?)"
  ).run(cat.id);
  return db;
}

const TABLES = ["accounts", "categories", "transactions", "rules"] as const;
function counts(db: Database): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of TABLES) {
    out[t] = (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
  }
  return out;
}

describe("migration 003 (accounts CHECK gains 'credit')", () => {
  it("rebuilds accounts on a populated DB without losing or changing data", () => {
    const db = dbWithDataAt002();
    const countsBefore = counts(db);
    const accountsBefore = db.prepare("SELECT * FROM accounts ORDER BY id").all();
    const txSampleBefore = db
      .prepare(
        "SELECT id, account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash FROM transactions ORDER BY id"
      )
      .all();
    const sumBefore = db
      .prepare("SELECT SUM(amount_cents) AS s FROM transactions")
      .get() as { s: number };

    // real MIGRATIONS_DIR: 003 and every later migration are pending here.
    // Assert that 003 ran rather than pinning the exact list — otherwise every
    // future additive migration breaks a test that is not about it.
    const applied = migrate(db);
    expect(applied).toContain("003_account_type_credit.sql");

    // data intact: counts + full row samples + money total
    expect(counts(db)).toEqual(countsBefore);
    expect(db.prepare("SELECT * FROM accounts ORDER BY id").all()).toEqual(accountsBefore);
    expect(
      db
        .prepare(
          "SELECT id, account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash FROM transactions ORDER BY id"
        )
        .all()
    ).toEqual(txSampleBefore);
    expect(db.prepare("SELECT SUM(amount_cents) AS s FROM transactions").get()).toEqual(sumBefore);

    // FK integrity: check is empty and enforcement is back ON
    expect(db.pragma("foreign_key_check")).toEqual([]);
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(() =>
      db
        .prepare(
          "INSERT INTO transactions (account_id, booking_date, amount_cents, import_hash) VALUES (999, '2026-01-01', 1, 'nofk')"
        )
        .run()
    ).toThrow(/FOREIGN KEY/);

    // new type works, garbage still rejected
    expect(() =>
      db.prepare("INSERT INTO accounts (name, type) VALUES ('Kreditkarte', 'credit')").run()
    ).not.toThrow();
    expect(() =>
      db.prepare("INSERT INTO accounts (name, type) VALUES ('X', 'quatsch')").run()
    ).toThrow(/CHECK/);

    // idempotent on re-run
    expect(migrate(db)).toEqual([]);
  });

  it("keeps per-account import_hash dedup working on the rebuilt schema", () => {
    const db = dbWithDataAt002();
    migrate(db);
    const insert = db.prepare(
      "INSERT INTO transactions (account_id, booking_date, amount_cents, import_hash) VALUES (?, '2026-07-01', -1, 'samehash')"
    );
    insert.run(1);
    expect(() => insert.run(1)).toThrow(/UNIQUE/);
    expect(() => insert.run(2)).not.toThrow();
  });
});

describe("migration runner foreign_keys=off marker", () => {
  it("rolls back a marked migration that leaves FK violations and restores foreign_keys", () => {
    const db = dbWithDataAt002();
    // full real set (incl. 003) plus a hostile rebuild-style migration that
    // orphans transactions — foreign_key_check must catch it before commit
    const dir = stageMigrations(() => true);
    writeFileSync(
      path.join(dir, "999_bad.sql"),
      "-- runner:foreign_keys=off\nDELETE FROM accounts;\n"
    );
    const accountsBefore = db.prepare("SELECT * FROM accounts ORDER BY id").all();

    expect(() => migrate(db, dir)).toThrow(/foreign_key_check/);

    // rollback: accounts untouched, bad migration not recorded, FKs back ON
    expect(db.prepare("SELECT * FROM accounts ORDER BY id").all()).toEqual(accountsBefore);
    expect(
      db.prepare("SELECT filename FROM schema_migrations WHERE filename = '999_bad.sql'").get()
    ).toBeUndefined();
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    // 003 (sorted before 999_bad) was applied and stays applied
    expect(
      db
        .prepare("SELECT filename FROM schema_migrations WHERE filename = '003_account_type_credit.sql'")
        .get()
    ).toBeDefined();
  });

  it("refuses to run a marked migration inside an open transaction", () => {
    const db = dbWithDataAt002();
    db.exec("BEGIN");
    try {
      expect(() => migrate(db)).toThrow(/inside an open transaction/);
    } finally {
      db.exec("ROLLBACK");
    }
    // outside a transaction it applies cleanly
    expect(migrate(db)).toContain("003_account_type_credit.sql");
  });
});
