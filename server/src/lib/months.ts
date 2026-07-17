/**
 * Month handling as pure "YYYY-MM" string arithmetic — no Date objects, no
 * timezone math (CLAUDE.md rule 2). Server-side twin of web/src/lib/month.ts,
 * implemented independently because workspaces do not share code.
 */

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const YEAR_RE = /^\d{4}$/;

/**
 * Sargable month filter for SQL WHERE clauses — consumes two `?` params
 * (month, month) and requires the transactions table aliased as `t`.
 * A range instead of substr() keeps the booking_date index usable; '-99' is a
 * safe upper bound above any real '-DD' suffix.
 */
export const MONTH_FILTER_SQL =
  "t.booking_date >= ? || '-01' AND t.booking_date <= ? || '-99'";

export function isValidMonth(ym: string): boolean {
  return MONTH_RE.test(ym);
}

/** Total month index since year 0 — the integer backbone of all month math. */
function toIndex(ym: string): number {
  return Number(ym.slice(0, 4)) * 12 + (Number(ym.slice(5, 7)) - 1);
}

function fromIndex(index: number): string {
  // Months before year 0 cannot be represented as "YYYY-MM" — String(-1)
  // .padStart would otherwise produce silent garbage. Fail loudly instead.
  if (index < 0) {
    throw new Error(`Monat vor Jahr 0 nicht darstellbar (Index ${index})`);
  }
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}

/** Shift a "YYYY-MM" string by delta months using integer math only. */
export function shiftMonth(ym: string, delta: number): string {
  return fromIndex(toIndex(ym) + delta);
}

/**
 * Number of months in the inclusive range [from, to].
 * from === to -> 1; from > to -> 0 or negative (caller validates order first).
 */
export function monthSpan(from: string, to: string): number {
  return toIndex(to) - toIndex(from) + 1;
}

/**
 * Signed distance in months between two months: "2026-07" -> "2026-12" = 5.
 * from === to -> 0; `to` before `from` -> negative (the caller decides what
 * that means — the goals API reads it as "deadline passed").
 *
 * A plain distance, deliberately NOT a window size: whether either endpoint
 * counts as a payable month is the caller's business (see lib/goals-math.ts,
 * remainingMonths). Pure integer math on the month index, so year boundaries
 * are not a special case: 2026-11 -> 2027-02 = 3.
 */
export function monthDiff(from: string, to: string): number {
  return toIndex(to) - toIndex(from);
}

/** Inclusive list of "YYYY-MM" strings from `from` to `to` (gap filling). */
export function monthRange(from: string, to: string): string[] {
  const span = monthSpan(from, to);
  const months: string[] = [];
  for (let i = 0; i < span; i++) {
    months.push(shiftMonth(from, i));
  }
  return months;
}
