// Month handling as pure "YYYY-MM" string arithmetic — no Date objects for
// anything that touches the DB (see CLAUDE.md rule 2).

const YM_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function assertMonth(ym: string): void {
  if (!YM_PATTERN.test(ym)) {
    throw new Error(`Ungültiger Monat: "${ym}" (erwartet "YYYY-MM")`);
  }
}

/** Shift a "YYYY-MM" string by delta months using integer math only. */
export function shiftMonth(ym: string, delta: number): string {
  assertMonth(ym);
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  // Euclidean modulo: defensive against negative totals (JS % keeps the sign).
  const nm = (((total % 12) + 12) % 12) + 1;
  return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}`;
}

// Display names only — the "YYYY-MM" value itself stays the API contract.
const MONTH_NAMES = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
] as const;

/** Human-readable German label for a "YYYY-MM" string, e.g. "Juli 2026". */
export function monthLabel(ym: string): string {
  assertMonth(ym);
  const name = MONTH_NAMES[Number(ym.slice(5, 7)) - 1];
  return `${name} ${ym.slice(0, 4)}`;
}

/**
 * Month label for an ISO date "YYYY-MM-DD", e.g. "2027-06-15" -> "Juni 2027".
 * Goals carry a day, but the app reasons in months only (docs/api.md) — the day
 * is dropped by slicing, never by parsing into a Date (no timezone can shift a
 * substring). Unreadable input is passed through verbatim instead of throwing:
 * a goal list must not blank out over one odd date string.
 */
export function monthLabelFromDate(isoDate: string): string {
  const ym = isoDate.slice(0, 7);
  return YM_PATTERN.test(ym) ? monthLabel(ym) : isoDate;
}

/** German month name only (no year), e.g. "Juli" — for year-table rows. */
export function monthName(ym: string): string {
  assertMonth(ym);
  // assertMonth guarantees the index is 0..11.
  return MONTH_NAMES[Number(ym.slice(5, 7)) - 1]!;
}

// Static short names for chart axes — no Date objects, no locale lookups.
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mär",
  "Apr",
  "Mai",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Okt",
  "Nov",
  "Dez",
] as const;

/**
 * Short German axis label with two-digit year, e.g. "Jul 26". The year stays
 * in so a 6-month range crossing a year boundary remains unambiguous.
 */
export function monthShortLabel(ym: string): string {
  assertMonth(ym);
  const name = MONTH_SHORT[Number(ym.slice(5, 7)) - 1];
  return `${name} ${ym.slice(2, 4)}`;
}

/**
 * The `count` months ending at `end` (inclusive), ascending — e.g.
 * lastMonths("2026-07", 6) → ["2026-02", …, "2026-07"]. Pure string math.
 */
export function lastMonths(end: string, count: number): string[] {
  assertMonth(end);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`Ungültige Monatsanzahl: ${count}`);
  }
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(shiftMonth(end, -i));
  }
  return out;
}

/** Current month as "YYYY-MM" (local clock, display default only). */
export function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
