import { createHash } from "node:crypto";

/**
 * Deduplication hash for imported transactions.
 * SHA-256 over booking_date + "|" + amount_cents + "|" + purpose + "|" + counterparty.
 * purpose/counterparty are normalized: null/undefined -> "", then trimmed.
 * Backed by a UNIQUE index on transactions.import_hash.
 */
export function importHash(
  bookingDate: string,
  amountCents: number,
  purpose: string | null | undefined,
  counterparty: string | null | undefined
): string {
  const norm = (s: string | null | undefined) => (s ?? "").trim();
  const payload = `${bookingDate}|${amountCents}|${norm(purpose)}|${norm(counterparty)}`;
  return createHash("sha256").update(payload, "utf8").digest("hex");
}
