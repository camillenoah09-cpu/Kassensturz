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

/** Thrown when the preset's header row is not found — the caller maps this to HTTP 400. */
export class HeaderNotFoundError extends Error {}

/**
 * Thrown when the header row was located but only PART of the preset's mapped
 * columns exist in it (wrong preset for a superficially similar format).
 * Importing anyway would fill counterparty/purpose with "" everywhere: rules
 * would never match and the dedup hash would be computed over empty fields.
 * The caller maps this to HTTP 400; the message names the missing column(s)
 * and any preset whose mapping fully matches the header.
 */
export class PresetMismatchError extends Error {}

/**
 * Parse a CSV buffer and insert the rows for one account.
 *
 * Dedup (spec in docs/schema.md): ON CONFLICT(account_id, import_hash) DO NOTHING
 * against the composite UNIQUE index — scoped per account, and only that
 * conflict is swallowed; any other constraint violation still throws.
 * Exact duplicate rows WITHIN one file get a 1-based occurrence counter in the
 * hash payload, so real same-day duplicate bookings survive while re-importing
 * the same file stays idempotent (covered by tests, not by hope).
 * Active rules are applied at insert time (autoCategorized/uncategorized
 * only count freshly inserted rows).
 */
export function importCsv(
  db: Database,
  args: { buffer: Uint8Array; preset: ImportPreset; accountId: number; sourceFile: string }
): ImportSummary {
  const { headerFound, partialHeader, transactions, errors } = parseBankCsv(
    args.buffer,
    args.preset
  );
  if (partialHeader !== null) {
    throw new PresetMismatchError(partialHeader.message);
  }
  if (!headerFound) {
    throw new HeaderNotFoundError(
      "Kopfzeile nicht gefunden – passt das gewählte Bank-Preset zur Datei?"
    );
  }
  const rules = loadActiveRules(db);

  const insert = db.prepare(
    `INSERT INTO transactions
       (account_id, booking_date, value_date, amount_cents, currency,
        counterparty, purpose, category_id, import_hash, source_file)
     VALUES (?, ?, ?, ?, 'EUR', ?, ?, ?, ?, ?)
     ON CONFLICT(account_id, import_hash) DO NOTHING`
  );

  let imported = 0;
  let duplicates = 0;
  let autoCategorized = 0;

  // 1-based occurrence counter of identical (booking_date, amount_cents,
  // purpose, counterparty) tuples within THIS file; normalization (trim)
  // matches the hash payload. JSON key = unambiguous, no separator collisions.
  const occurrences = new Map<string, number>();

  const run = db.transaction(() => {
    for (const tx of transactions) {
      const key = JSON.stringify([
        tx.bookingDate,
        tx.amountCents,
        tx.purpose.trim(),
        tx.counterparty.trim(),
      ]);
      const occ = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, occ);
      const hash = importHash(tx.bookingDate, tx.amountCents, tx.purpose, tx.counterparty, occ);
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
