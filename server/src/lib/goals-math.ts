/**
 * Savings-goal arithmetic (phase 3) — the single source of truth for every
 * rate the app shows. The UI does not recompute these values, it renders what
 * GET /api/goals returns; only the what-if slider computes client-side, using
 * the formulas documented verbatim in docs/api.md.
 *
 * Rules (CLAUDE.md): money is integer cents, months are "YYYY-MM" strings.
 * No Date objects, no floats. Every ceil-division runs as integer arithmetic
 * (see requiredMonthlyCents) rather than Math.ceil() on a float quotient.
 */

import { monthDiff, shiftMonth } from "./months";

/**
 * Months you still pay into a goal: from `fromMonth` (EXCLUSIVE, = the current
 * month, whose allocation is already reflected in savedCents) to `toMonth`
 * (INCLUSIVE, = the target month). "2026-07" -> "2026-12" = 5.
 *
 * Negative when the target month lies before the current one (overdue goal) —
 * the caller decides what that means; requiredMonthlyCents() returns null.
 */
export function monthsBetween(fromMonth: string, toMonth: string): number {
  return monthDiff(fromMonth, toMonth);
}

/**
 * Cents you must put aside per month to reach the goal on time — rounded UP,
 * because a truncated rate misses the target by up to (months - 1) cents.
 *
 * Ceil-division without float risk: ceil(a/b) === floor((a + b - 1) / b) for
 * integers a >= 0, b > 0. The division below is exact rather than "close
 * enough" because both operands stay well inside IEEE-754's exact integer
 * range (|value| < 2^53): amounts are cents (2^53 cents is ~90 trillion EUR)
 * and `months` is a month distance, so (missing + months - 1) can never reach
 * that bound in this app. Math.floor on an exact quotient is exact.
 *
 * Precedence (matches docs/api.md, so the endpoint is a plain pass-through):
 * monthsRemaining <= 0 -> null WINS over the "already saved" case. A goal
 * whose deadline has passed has no meaningful monthly rate, reached or not;
 * "how much per month?" has no answer when there are no months left.
 */
export function requiredMonthlyCents(
  targetCents: number,
  savedCents: number,
  monthsRemaining: number
): number | null {
  if (monthsRemaining <= 0) return null;
  const missing = targetCents - savedCents;
  if (missing <= 0) return 0; // goal reached (or over-saved): nothing left to do
  return Math.floor((missing + monthsRemaining - 1) / monthsRemaining);
}

/**
 * Months needed to reach the goal at a given monthly rate — the what-if
 * direction. ceil((target - saved) / monthly), same integer ceil-division.
 *
 * Precedence, opposite to requiredMonthlyCents() on purpose: "already saved"
 * WINS over rate <= 0. A reached goal needs 0 further months no matter what
 * you would pay in; the rate is irrelevant once nothing is missing. A rate of
 * 0 (or negative) with something still missing never reaches the goal -> null,
 * not Infinity — the UI shows "—" instead of formatting a nonsense number.
 */
export function monthsNeeded(
  targetCents: number,
  savedCents: number,
  monthlyCents: number
): number | null {
  const missing = targetCents - savedCents;
  if (missing <= 0) return 0;
  if (monthlyCents <= 0) return null;
  return Math.floor((missing + monthlyCents - 1) / monthlyCents);
}

/**
 * Month in which the goal is reached: currentMonth + monthsNeeded. The exact
 * inverse of monthsBetween(), which counts from the current month exclusively —
 * so monthsNeeded = 0 (already reached) projects onto currentMonth itself.
 * Passes null through, so it chains directly onto monthsNeeded().
 */
export function projectedTargetMonth(
  currentMonth: string,
  monthsNeededValue: number | null
): string | null {
  if (monthsNeededValue === null) return null;
  return shiftMonth(currentMonth, monthsNeededValue);
}
