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
 * DB path for the server process: the KASSENSTURZ_DB env var (if set and
 * non-empty) overrides the default data/kassensturz.db. Purpose: browser
 * verification and E2E QA against a throwaway database without touching
 * Noah's real data. openDb() creates the parent directory as usual.
 */
export function resolveDbPath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.KASSENSTURZ_DB;
  if (override !== undefined && override.trim() !== "") return override;
  return DEFAULT_DB_PATH;
}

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
 * Marker line for table-rebuild migrations (e.g. 003): PRAGMA foreign_keys
 * cannot be toggled inside a transaction, so the runner turns it off BEFORE
 * the migration's transaction and hard-verifies with PRAGMA foreign_key_check
 * BEFORE the commit — a violation throws and rolls the rebuild back.
 */
const FK_OFF_MARKER = /^--\s*runner:foreign_keys\s*=\s*off\s*$/i;

/**
 * The marker only counts in the LEADING comment block: lines before the first
 * line that is neither blank nor a "--" comment. A file-wide scan would also
 * match the marker text inside SQL string literals (e.g. seed data quoting
 * the marker) and silently run such a migration with foreign keys off.
 */
export function hasFkOffMarker(sql: string): boolean {
  for (const rawLine of sql.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;
    if (!line.startsWith("--")) return false; // first real statement -> stop scanning
    if (FK_OFF_MARKER.test(line)) return true;
  }
  return false;
}

interface FkViolation {
  table: string;
  rowid: number | null;
  parent: string;
  fkid: number;
}

/**
 * Apply pending migrations from db/migrations/*.sql in filename order.
 * Tracked in schema_migrations; each migration runs inside a transaction.
 * Idempotent: already-applied files are skipped.
 *
 * Migrations with the `-- runner:foreign_keys=off` marker in their LEADING
 * comment block run with foreign keys disabled (table rebuilds need to DROP
 * a referenced table); they are verified with PRAGMA foreign_key_check before
 * commit, and foreign_keys is restored afterwards either way.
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
    const fkOff = hasFkOffMarker(sql);
    if (fkOff) {
      if (db.inTransaction) {
        // the pragma would be a silent no-op and the rebuild would fail mid-way
        throw new Error(
          `Migration ${file} needs foreign_keys=off, which cannot be toggled inside an open transaction`
        );
      }
      db.pragma("foreign_keys = OFF");
    }
    try {
      const run = db.transaction(() => {
        db.exec(sql);
        if (fkOff) {
          const violations = db.pragma("foreign_key_check") as FkViolation[];
          if (violations.length > 0) {
            const sample = violations
              .slice(0, 5)
              .map((v) => `${v.table}(rowid ${v.rowid ?? "?"}) -> ${v.parent}`)
              .join(", ");
            throw new Error(
              `Migration ${file}: foreign_key_check found ${violations.length} violation(s): ${sample}`
            );
          }
        }
        insertDone.run(file);
      });
      run();
    } finally {
      if (fkOff) db.pragma("foreign_keys = ON");
    }
    applied.push(file);
  }
  return applied;
}
