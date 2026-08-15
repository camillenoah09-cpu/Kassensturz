// Month handling as pure "YYYY-MM" string arithmetic — no Date objects for
// anything that touches the DB (see CLAUDE.md rule 2).

import type { Lang } from "../i18n/messages";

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
// Static tables per language, still no Date objects and no Intl.DateTimeFormat:
// a month name must never depend on a parsed date, or the timezone bugs rule 2
// exists to prevent would come back in through the label.
const MONTH_NAMES: Record<Lang, readonly string[]> = {
  de: [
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
  ],
  en: [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ],
};

/** Human-readable label for a "YYYY-MM" string, e.g. "Juli 2026" / "July 2026". */
export function monthLabel(ym: string, lang: Lang = "de"): string {
  assertMonth(ym);
  const name = MONTH_NAMES[lang][Number(ym.slice(5, 7)) - 1];
  return `${name} ${ym.slice(0, 4)}`;
}

/**
 * Month label for an ISO date "YYYY-MM-DD", e.g. "2027-06-15" -> "Juni 2027".
 * Goals carry a day, but the app reasons in months only (docs/api.md) — the day
 * is dropped by slicing, never by parsing into a Date (no timezone can shift a
 * substring). Unreadable input is passed through verbatim instead of throwing:
 * a goal list must not blank out over one odd date string.
 */
export function monthLabelFromDate(isoDate: string, lang: Lang = "de"): string {
  const ym = isoDate.slice(0, 7);
  return YM_PATTERN.test(ym) ? monthLabel(ym, lang) : isoDate;
}

/** Month name only (no year), e.g. "Juli" / "July" — for year-table rows. */
export function monthName(ym: string, lang: Lang = "de"): string {
  assertMonth(ym);
  // assertMonth guarantees the index is 0..11.
  return MONTH_NAMES[lang][Number(ym.slice(5, 7)) - 1]!;
}

// Static short names for chart axes — no Date objects, no locale lookups.
const MONTH_SHORT: Record<Lang, readonly string[]> = {
  de: ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/**
 * Short axis label with two-digit year, e.g. "Jul 26". The year stays in so a
 * 6-month range crossing a year boundary remains unambiguous.
 */
export function monthShortLabel(ym: string, lang: Lang = "de"): string {
  assertMonth(ym);
  const name = MONTH_SHORT[lang][Number(ym.slice(5, 7)) - 1];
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
