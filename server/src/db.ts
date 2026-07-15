import Database from "better-sqlite3";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Repo root (this file lives at <root>/server/src/db.ts). */
export const ROOT_DIR = path.resolve(HERE, "..", "..");
export const MIGRATIONS_DIR = path.join(ROOT_DIR, "db", "migrations");
export const DEFAULT_DB_PATH = path.join(ROOT_DIR, "data", "kassensturz.db");

/**
 * Open a SQLite database. Creates the data/ directory for file databases.
 * Tests pass ":memory:". Foreign keys are always ON.
 */
export function openDb(dbPath: string = DEFAULT_DB_PATH): Database.Database {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath);
  if (dbPath !== ":memory:") {
    db.pragma("journal_mode = WAL");
  }
  db.pragma("foreign_keys = ON");
  return db;
}

/**
 * Apply pending migrations from db/migrations/*.sql in filename order.
 * Tracked in schema_migrations; each migration runs inside a transaction.
 * Idempotent: already-applied files are skipped.
 */
export function migrate(db: Database.Database, migrationsDir: string = MIGRATIONS_DIR): string[] {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       filename TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
     )`
  );
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const done = new Set(
    (db.prepare("SELECT filename FROM schema_migrations").all() as Array<{ filename: string }>).map(
      (r) => r.filename
    )
  );
  const insertDone = db.prepare("INSERT INTO schema_migrations (filename) VALUES (?)");
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = readFileSync(path.join(migrationsDir, file), "utf8");
    const run = db.transaction(() => {
      db.exec(sql);
      insertDone.run(file);
    });
    run();
    applied.push(file);
  }
  return applied;
}
