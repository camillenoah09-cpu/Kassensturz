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
  const nm = (total % 12) + 1;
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

/** Current month as "YYYY-MM" (local clock, display default only). */
export function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
