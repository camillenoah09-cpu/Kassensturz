import { createHash } from "node:crypto";

/**
 * Deduplication hash for imported transactions. Spec: docs/schema.md.
 *
 * Payload (joined with "|", hashed as SHA-256 over UTF-8, hex digest):
 *   esc(bookingDate) | amountCents | esc(purpose) | esc(counterparty) | occurrence
 *
 * - purpose/counterparty are normalized first: null/undefined -> "", then trimmed.
 * - esc() makes the payload unambiguous: "\" -> "\\", then "|" -> "\|" per field.
 *   Without it, purpose="a" + counterparty="b|c" would collide with
 *   purpose="a|b" + counterparty="c".
 * - occurrence is the 1-based counter of identical (bookingDate, amountCents,
 *   purpose, counterparty) tuples within ONE import file: real same-day
 *   duplicate bookings survive, while re-importing the same file produces the
 *   same occurrence sequence and stays idempotent.
 *
 * Backed by the composite UNIQUE index on transactions(account_id, import_hash):
 * dedup is scoped per account.
 */
function esc(field: string): string {
  return field.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

export function importHash(
  bookingDate: string,
  amountCents: number,
  purpose: string | null | undefined,
  counterparty: string | null | undefined,
  occurrence = 1
): string {
  const norm = (s: string | null | undefined) => esc((s ?? "").trim());
  const payload = `${esc(bookingDate)}|${amountCents}|${norm(purpose)}|${norm(counterparty)}|${occurrence}`;
  return createHash("sha256").update(payload, "utf8").digest("hex");
}
