/**
 * Redaction for counterparty names before they leave the machine (phase 5).
 *
 * The privacy boundary (decisions.md 2026-08-10) excludes the purpose field
 * outright, because German bank exports pack contract, customer and invoice
 * numbers into it. Banks are not consistent about that, though: some write the
 * same identifiers into the counterparty field instead. This module catches
 * that leak, so the boundary holds regardless of which field the bank abused.
 *
 * Deliberately conservative about what counts as an identifier. German
 * counterparty names legitimately contain short numbers ("Tankstelle 24",
 * "Bäckerei 1893"), so only runs of 6+ digits are treated as identifiers —
 * short enough to catch customer numbers, long enough to spare store names and
 * years. Everything here is pure string work and unit-tested; nothing depends
 * on a database or a clock.
 */

/**
 * IBAN: 2 country letters, 2 check digits, then 10-30 alphanumerics. Matched
 * before the digit-run rule, otherwise the digit run inside an IBAN would be
 * replaced first and leave the country prefix stranded ("DE[Nr]12").
 */
const IBAN_RE = /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/gi;

/**
 * Card-like groups: 4+ groups of 4 digits separated by space or hyphen.
 * Matched before the plain digit run, which would otherwise only eat the
 * individual groups and leave the separators as "[Nr] [Nr] [Nr] [Nr]".
 */
const CARD_RE = /\b\d{4}([ -]\d{4}){3,}\b/g;

/** Any run of 6+ digits — customer, invoice, contract and mandate numbers. */
const LONG_DIGITS_RE = /\d{6,}/g;

/**
 * Cap on the returned name. Bank exports pad counterparty fields to fixed
 * widths and occasionally spill an address into them; 80 characters is well
 * past any real merchant name.
 */
const MAX_LENGTH = 80;

/**
 * Strip identifiers from a counterparty name and normalise whitespace.
 *
 * Returns null when there is nothing left worth sending — an empty input, or
 * a name that was nothing but an identifier. Callers group those under a
 * single "Ohne Empfänger" bucket rather than sending a row of placeholders.
 */
export function redactCounterparty(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;

  const cleaned = raw
    .replace(IBAN_RE, "[IBAN]")
    .replace(CARD_RE, "[Nr]")
    .replace(LONG_DIGITS_RE, "[Nr]")
    // collapse every whitespace run (bank exports contain tabs and newlines)
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned === "") return null;
  // a name that survives only as placeholders carries no information
  if (/^(\[IBAN\]|\[Nr\]|[\s,.;:/-])+$/.test(cleaned)) return null;

  return cleaned.length > MAX_LENGTH ? `${cleaned.slice(0, MAX_LENGTH).trimEnd()}…` : cleaned;
}
