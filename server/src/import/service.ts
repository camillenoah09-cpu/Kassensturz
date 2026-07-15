import type { Database } from "better-sqlite3";
import { importHash } from "../lib/hash";
import { categorize, loadActiveRules } from "../rules/engine";
import { parseBankCsv, type ParseRowError } from "./parser";
import type { ImportPreset } from "./presets";

export interface ImportSummary {
  imported: number;
  duplicates: number;
  errors: ParseRowError[];
  autoCategorized: number;
  uncategorized: number;
}

/**
 * Parse a CSV buffer and insert the rows for one account.
 *
 * Dedup: INSERT OR IGNORE against the UNIQUE index on import_hash —
 * re-importing the same file is idempotent (covered by tests, not by hope).
 * Active rules are applied at insert time (autoCategorized/uncategorized
 * only count freshly inserted rows).
 */
export function importCsv(
  db: Database,
  args: { buffer: Uint8Array; preset: ImportPreset; accountId: number; sourceFile: string }
): ImportSummary {
  const { transactions, errors } = parseBankCsv(args.buffer, args.preset);
  const rules = loadActiveRules(db);

  const insert = db.prepare(
    `INSERT OR IGNORE INTO transactions
       (account_id, booking_date, value_date, amount_cents, currency,
        counterparty, purpose, category_id, import_hash, source_file)
     VALUES (?, ?, ?, ?, 'EUR', ?, ?, ?, ?, ?)`
  );

  let imported = 0;
  let duplicates = 0;
  let autoCategorized = 0;

  const run = db.transaction(() => {
    for (const tx of transactions) {
      const hash = importHash(tx.bookingDate, tx.amountCents, tx.purpose, tx.counterparty);
      const categoryId = categorize(
        { counterparty: tx.counterparty, purpose: tx.purpose },
        rules
      );
      const info = insert.run(
        args.accountId,
        tx.bookingDate,
        tx.valueDate,
        tx.amountCents,
        tx.counterparty,
        tx.purpose,
        categoryId,
        hash,
        args.sourceFile
      );
      if (info.changes === 0) {
        duplicates++;
      } else {
        imported++;
        if (categoryId !== null) autoCategorized++;
      }
    }
  });
  run();

  return {
    imported,
    duplicates,
    errors,
    autoCategorized,
    uncategorized: imported - autoCategorized,
  };
}
