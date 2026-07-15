/**
 * Parse a German date string (DD.MM.YYYY, also tolerating D.M.YYYY and the
 * 2-digit-year variant DD.MM.YY that some bank exports use) into an ISO-8601
 * string "YYYY-MM-DD".
 *
 * Pure string manipulation — no Date objects, no timezone math.
 * Throws on invalid input; callers collect the error per row.
 */
const DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/;

/** Days per month in a non-leap year, index 0 = January. */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** Gregorian leap year rule — pure arithmetic, no Date objects. */
function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function parseGermanDate(raw: string): string {
  const s = raw.trim();
  const m = DATE_RE.exec(s);
  if (!m) {
    throw new Error(`Datum nicht lesbar: "${raw}" (erwartet DD.MM.YYYY)`);
  }
  const day = (m[1] as string).padStart(2, "0");
  const month = (m[2] as string).padStart(2, "0");
  const yearRaw = m[3] as string;
  // Assumption: 2-digit years are 20xx (bank exports do not reach back to the 1900s).
  const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;

  const dayNum = Number(day);
  const monthNum = Number(month);
  const yearNum = Number(year);
  if (monthNum < 1 || monthNum > 12 || dayNum < 1) {
    throw new Error(`Datum ungültig: "${raw}"`);
  }
  // Calendar check: reject impossible days like 31.02. or 29.02. in non-leap years.
  const maxDay =
    monthNum === 2 && isLeapYear(yearNum) ? 29 : (DAYS_IN_MONTH[monthNum - 1] as number);
  if (dayNum > maxDay) {
    throw new Error(`Datum ungültig: "${raw}" (Tag ${dayNum} existiert nicht in Monat ${monthNum})`);
  }
  return `${year}-${month}-${day}`;
}
