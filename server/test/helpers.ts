import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Database } from "better-sqlite3";
import { migrate, openDb } from "../src/db";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.resolve(HERE, "..", "..", "fixtures");

export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(FIXTURES_DIR, name)));
}

/** Fresh in-memory DB with all migrations (incl. seed) applied. */
export function createTestDb(): Database {
  const db = openDb(":memory:");
  migrate(db);
  return db;
}
