/**
 * The what-if arithmetic — the ONLY goal math allowed on the client
 * (docs/api.md). Everything else the goals view shows (required_monthly_cents,
 * months_remaining, progress) comes ready-made from GET /api/goals and is never
 * recomputed here.
 *
 * Window semantics (decision 2026-07-17, hand calculation is the yardstick):
 * the remaining window is INCLUSIVE of the current month — every month m with
 * currentMonth <= m <= target month that has no allocation yet. So a fresh goal
 * "1.200 EUR bis 2027-06", opened in 2026-07, is 12 open months = 100,00 EUR
 * per month, exactly as Noah counts Juli…Juni on his fingers.
 *
 * These functions mirror server/src/lib/goals-math.ts, so the live preview and
 * the next reload agree to the cent. Change one side, change the other.
 */

import { shiftMonth } from "./month";

/**
 * Number of PAYMENTS needed to reach the goal at a given monthly rate:
 * ceil((target - saved) / monthly) as INTEGER math: floor((a + b - 1) / b).
 * Never Math.ceil(a / b) on a float quotient — that loses the last cent.
 *
 * Precedence (mirrors the server): "already saved" WINS over "rate <= 0".
 * A reached goal needs 0 further payments whatever you would pay in. A rate of
 * 0 or less with something still missing never reaches the goal -> null (not
 * Infinity), which the UI renders as a hint instead of a nonsense number.
 */
export function monthsNeeded(
  targetCents: number,
  savedCents: number,
  monthlyCents: number,
): number | null {
  const missing = targetCents - savedCents;
  if (missing <= 0) return 0;
  if (monthlyCents <= 0) return null;
  return Math.floor((missing + monthlyCents - 1) / monthlyCents);
}

/**
 * The month the goal is reached in, as pure "YYYY-MM" string math (shiftMonth),
 * no Date objects. Passes null through so it chains onto monthsNeeded().
 *
 * The off-by-one that the inclusive window forces: if the current month is
 * still open (no allocation yet), the FIRST of the N payments happens in the
 * current month, so the last one lands on currentMonth + (N - 1). Once the
 * current month is allocated, payments start next month: currentMonth + N.
 * `currentMonthAllocated` is derived by the caller from allocations[] — there
 * is no server field for it.
 *
 * Deliberate simplification (documented in docs/api.md): the what-if assumes a
 * steady rate from now on and ignores allocations already booked into FUTURE
 * months — those sit in savedCents but do not shrink this projection's window.
 * The server's required_monthly_cents does account for them, so for a goal with
 * future allocations the two views may differ by a month. That is the price of
 * a projection that answers "what if I now pay X every month?".
 */
export function projectedTargetMonth(
  currentMonth: string,
  monthsNeededValue: number | null,
  currentMonthAllocated: boolean,
): string | null {
  if (monthsNeededValue === null) return null;
  // Already reached: no payment left, so the goal is "done" this very month.
  // Without this guard the N - 1 below would point into the past.
  if (monthsNeededValue === 0) return currentMonth;
  return shiftMonth(
    currentMonth,
    currentMonthAllocated ? monthsNeededValue : monthsNeededValue - 1,
  );
}
