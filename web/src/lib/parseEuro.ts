/**
 * Parse a user-typed euro amount into integer cents — pure string surgery, no
 * parseFloat/Number on the raw text (CLAUDE.md rule 1). The counterpart of
 * formatCents: everything the app calculates with stays integer cents.
 *
 * Accepts German and English input, because Noah types both:
 *   "1200"      -> 120000    "1.200,50" -> 120050    "1200.50" -> 120050
 *   "0,5"       -> 50        "1,200.50" -> 120050    ",50"     -> 50
 *   "1.200"     -> 120000    "1.234.567,89" -> 123456789
 *
 * Separator rule (the only ambiguity worth a decision): the LAST separator
 * decides. Followed by 1–2 digits it is the decimal separator, followed by
 * exactly 3 digits it is a thousands group — so "1.200" is twelve hundred euros
 * (German reading), while "1200.50" is 1200 euros 50 cents. A separator can be
 * either grouping or decimal within one input, never both ("1.200.50" -> null),
 * and grouping separators must be consistent ("1.234,567" -> null).
 *
 * Returns null for anything unreadable — the caller renders the error. The sign
 * is parsed but NOT range-checked here: "is 0 allowed?" is the caller's
 * question (0 deletes an allocation, but a goal target must be > 0).
 */

// Currency symbol and any flavour of space are noise, not data.
const NOISE_RE = /[€\s  ]/g;
const BODY_RE = /^([+-]?)([\d.,]+)$/;
const PLAIN_RE = /^\d+$/;
const GROUPED_RE = /^\d{1,3}([.,]\d{3})*$/;

export function parseEuroToCents(input: string): number | null {
  const cleaned = input.replace(NOISE_RE, "");
  const match = BODY_RE.exec(cleaned);
  if (match === null) return null;

  const sign = match[1] === "-" ? -1 : 1;
  const body = match[2]!;
  if (!/\d/.test(body)) return null; // e.g. ",." — separators without digits

  const lastSep = Math.max(body.lastIndexOf(","), body.lastIndexOf("."));

  let intPart: string;
  let centPart: string;

  if (lastSep === -1) {
    intPart = body;
    centPart = "00";
  } else {
    const head = body.slice(0, lastSep);
    const tail = body.slice(lastSep + 1);
    if (/^\d{1,2}$/.test(tail)) {
      // decimal separator: "1.200,50" | "1200.50" | ",50"
      intPart = head === "" ? "0" : head;
      // "1.200.50": the same char cannot group AND separate the cents.
      if (intPart.includes(body[lastSep]!)) return null;
      centPart = tail.padEnd(2, "0"); // "5" -> "50", never "05"
    } else if (/^\d{3}$/.test(tail)) {
      // thousands group, no cents typed: "1.200" | "1,200"
      intPart = body;
      centPart = "00";
    } else {
      return null; // "1.2345" — neither cents nor a group
    }
  }

  if (!PLAIN_RE.test(intPart)) {
    if (!GROUPED_RE.test(intPart)) return null; // "12.34.56"
    const separators = intPart.replace(/\d/g, "");
    if (new Set(separators).size > 1) return null; // "1.234,567"
  }

  // Both operands are integers well inside 2^53, so this stays exact.
  const total = Number(intPart.replace(/[.,]/g, "")) * 100 + Number(centPart);
  if (!Number.isSafeInteger(total)) return null;
  return total === 0 ? 0 : sign * total; // fold "-0" into 0
}
