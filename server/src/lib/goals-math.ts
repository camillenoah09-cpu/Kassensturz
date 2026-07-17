/**
 * Savings-goal arithmetic (phase 3) — the single source of truth for every
 * rate the app shows. The UI does not recompute these values, it renders what
 * GET /api/goals returns; only the what-if slider computes client-side, using
 * the formulas documented verbatim in docs/api.md.
 *
 * THE WINDOW INVARIANT (decisions.md 2026-07-17 — the reason this file exists):
 * the remaining window is INCLUSIVE of currentMonth and excludes every month
 * that already has an allocation. Noah's hand calculation is the yardstick:
 * "1200 EUR bis Juni, jetzt ist Juli" means Jul..Jun = 12 months = 100,00/month.
 * Two properties follow, and both are tested:
 *   1. The rate does not jump when you allocate: allocating the required rate
 *      for a month removes that month from the window AND lowers the missing
 *      amount by the same share -> same rate next time.
 *   2. No double counting: a future allocation inside the window counts once
 *      (in saved), because its month leaves the window.
 *
 * Rules (CLAUDE.md): money is integer cents, months are "YYYY-MM" strings.
 * No Date objects, no floats. Every ceil-division runs as integer arithmetic
 * rather than Math.ceil() on a float quotient.
 */

import { monthDiff, shiftMonth } from "./months";

/**
 * Size of the remaining window: months m with currentMonth <= m <= targetMonth
 * that have NO allocation yet. This is `months_remaining` in the API — the
 * "noch N offene Monate" the UI shows, and the divisor of the monthly rate.
 *
 * Inclusive of currentMonth: the current month is still open to pay into,
 * unless it already has an allocation. targetMonth before currentMonth -> 0
 * (empty window, deadline passed). Allocations outside the window (already
 * past, or after the target month) do not shrink it — they only count into
 * savedCents.
 */
export function remainingMonths(
  currentMonth: string,
  targetMonth: string,
  allocatedMonths: Iterable<string>
): number {
  const span = monthDiff(currentMonth, targetMonth);
  if (span < 0) return 0; // deadline already passed -> nothing left to spread over
  const allocated = new Set(allocatedMonths);
  let open = 0;
  for (let i = 0; i <= span; i++) {
    if (!allocated.has(shiftMonth(currentMonth, i))) open++;
  }
  return open;
}

/**
 * Cents to put aside in each open month — rounded UP, because a truncated rate
 * misses the target by up to (months - 1) cents.
 *
 * Ceil-division without float risk: ceil(a/b) === floor((a + b - 1) / b) for
 * integers a >= 0, b > 0. Exact rather than "close enough" because both
 * operands stay inside IEEE-754's exact integer range (|value| < 2^53): the
 * API caps amounts at 1e12 cents and `months` is a month count, so
 * (missing + months - 1) can never reach that bound.
 *
 * Precedence (matches docs/api.md, so the endpoint is a plain pass-through):
 * monthsRemaining <= 0 -> null WINS over the "already saved" case. With an
 * empty window there is no month left to pay in, so "how much per month?" has
 * no answer — reached or not.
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
 * Number of monthly payments needed at a given rate — the what-if direction.
 * ceil((target - saved) / monthly), same integer ceil-division.
 *
 * A COUNT OF PAYMENTS, not a month distance: turn it into a month with
 * projectedTargetMonth(), which knows whether the current month still counts
 * as one of them. The what-if deliberately ignores future allocations (the
 * client does too) — it answers "at this rate from now on, when am I done?".
 *
 * Precedence, opposite to requiredMonthlyCents() on purpose: "already saved"
 * WINS over rate <= 0. A reached goal needs 0 further payments no matter what
 * you would pay in. A rate of 0 (or less) with something still missing never
 * reaches the goal -> null, not Infinity — the UI shows "—".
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
 * Month in which the goal is reached after `monthsNeededValue` payments —
 * INCLUSIVE semantics, bit-identical to the client implementation (api.md):
 *
 *   - null -> null (chains straight onto monthsNeeded)
 *   - 0 -> currentMonth (already reached, nothing left to pay)
 *   - current month still OPEN -> currentMonth + (N - 1): the first payment
 *     happens THIS month, so N = 1 lands on currentMonth itself
 *   - current month ALREADY allocated -> currentMonth + N: payments start next
 *     month, this one is spoken for
 *
 * `currentMonthAllocated` is derived by the client from allocations[] — there
 * is deliberately no extra API field for it.
 */
export function projectedTargetMonth(
  currentMonth: string,
  monthsNeededValue: number | null,
  currentMonthAllocated: boolean
): string | null {
  if (monthsNeededValue === null) return null;
  if (monthsNeededValue === 0) return currentMonth;
  return shiftMonth(
    currentMonth,
    currentMonthAllocated ? monthsNeededValue : monthsNeededValue - 1
  );
}
