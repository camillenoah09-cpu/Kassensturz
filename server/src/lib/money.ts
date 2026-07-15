/**
 * Parse a German-formatted amount string into integer cents.
 *
 * Accepted: "1.234,56", "-12,34", "+7,5", "1234", "0,5", "12.345.678,90".
 * Rejected: floats disguised as strings ("12.34"), garbage, empty strings.
 *
 * Pure string manipulation — no parseFloat, no toFixed, no rounding drift.
 * Throws on invalid input; callers collect the error per row.
 */
const AMOUNT_RE = /^([+-]?)(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/;

export function parseGermanAmount(raw: string): number {
  const s = raw.trim();
  const m = AMOUNT_RE.exec(s);
  if (!m) {
    throw new Error(`Betrag nicht lesbar: "${raw}"`);
  }
  const sign = m[1] === "-" ? -1 : 1;
  const intPart = (m[2] as string).replace(/\./g, "");
  // after padEnd, centPart is always 2 digits ("" -> "00")
  const centPart = (m[3] ?? "").padEnd(2, "0");
  const total = Number(intPart) * 100 + Number(centPart);
  if (!Number.isSafeInteger(total)) {
    throw new Error(`Betrag außerhalb des sicheren Integer-Bereichs: "${raw}"`);
  }
  return sign * total;
}
