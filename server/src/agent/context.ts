import type { Database } from "better-sqlite3";
import { MONTH_FILTER_SQL, monthRange, shiftMonth } from "../lib/months";
import { remainingMonths, requiredMonthlyCents } from "../lib/goals-math";
import { redactCounterparty } from "./redact";

/**
 * THE PRIVACY BOUNDARY (phase 5, decisions.md 2026-08-10).
 *
 * This file builds the ONLY payload that ever leaves the machine. If a value
 * is not assembled here, the model never sees it. Deliberately excluded:
 *
 *   - transactions.purpose  — German bank exports pack contract, customer and
 *                             invoice numbers into it: the highest density of
 *                             third-party identifiers, the least analytic value
 *   - IBANs, account names  — identify Noah and his bank, add nothing
 *   - booking_date (day)    — month granularity answers every question the
 *                             agent asks; the day only narrows identifiability
 *   - transaction ids       — meaningless outside this database
 *
 * Included, because the tips are worthless without it: aggregates plus
 * counterparty names with amounts and frequency. Names run through
 * redact.ts first (see the note there on banks that misuse the field).
 *
 * Everything is derived here rather than passed through from a route, so the
 * boundary is one function with one return type — auditable by reading it,
 * not by tracing call sites. The result is stored verbatim in
 * agent_reports.context_json and served by GET /api/agent/context.
 *
 * Money stays integer cents throughout (iron rule 1). savings_rate is the one
 * ratio, computed the same way as summary.ts so the agent and the dashboard
 * can never disagree.
 */

/** How many months of history the agent sees, including the current one. */
const TREND_MONTHS = 6;
/** Cap on counterparty rows — enough to spot patterns, not a full statement. */
const TOP_COUNTERPARTIES = 15;
/** A counterparty seen in at least this many distinct months counts as recurring. */
const RECURRING_MIN_MONTHS = 3;

export interface AgentContextGoal {
  id: number;
  name: string;
  target_cents: number;
  target_date: string | null;
  saved_cents: number;
  remaining_cents: number;
  months_remaining: number | null;
  required_monthly_cents: number | null;
}

export interface AgentContext {
  /** Bumped when the shape changes, so a cached context_json stays readable. */
  schema_version: 1;
  month: string;
  currency: "EUR";
  /** Restated inside the payload so the model never invents a purpose field. */
  privacy_note: string;
  totals: {
    income_cents: number;
    expense_cents: number;
    transfer_cents: number;
    uncategorized_cents: number;
    uncategorized_count: number;
    saldo_cents: number;
    savings_rate: number | null;
  };
  categories: Array<{ name: string; kind: string | null; sum_cents: number; count: number }>;
  trend: Array<{
    month: string;
    income_cents: number;
    expense_cents: number;
    saldo_cents: number;
  }>;
  /**
   * Outflows whose counterparty the bank left empty, as ONE aggregate. Kept
   * out of top_counterparties and recurring on purpose: in Noah's real July,
   * 76 of 106 bookings have no counterparty (VR-Bank credit-card rows), and
   * lumping them under a pseudo-name made that bucket rank first and qualify
   * as a recurring contract of ~379 EUR/month. It is an aggregation artifact,
   * not a merchant — reporting it as one would be a confident lie, and it
   * crowded the real merchants out of the list.
   */
  unnamed_outflow: { sum_cents: number; count: number };
  top_counterparties: Array<{ name: string; sum_cents: number; count: number }>;
  recurring: Array<{
    name: string;
    months_seen: number;
    typical_cents: number;
    latest_cents: number;
    first_month: string;
    last_month: string;
  }>;
  goals: AgentContextGoal[];
}

interface CategoryRow {
  categoryId: number | null;
  name: string | null;
  kind: string | null;
  sumCents: number;
  count: number;
}

interface MonthRow {
  month: string;
  income_cents: number;
  expense_cents: number;
}

interface CounterpartyRow {
  counterparty: string | null;
  month: string;
  sumCents: number;
  count: number;
}

interface GoalRow {
  id: number;
  name: string;
  target_cents: number;
  target_date: string | null;
}

/** Same definition as summary.ts — the agent must see the dashboard's number. */
function savingsRate(incomeCents: number, saldoCents: number): number | null {
  if (incomeCents <= 0) return null;
  return saldoCents / incomeCents;
}

/**
 * Median of a non-empty integer list, biased to the lower element on ties.
 * Median rather than mean because a single annual charge on an otherwise
 * monthly subscription would drag a mean far away from the recurring amount —
 * and "what do I pay for this normally?" is the question being answered.
 * Integer in, integer out: no float ever touches a cent value.
 */
function medianCents(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  // length >= 1 is a precondition; callers only build groups from real rows
  return sorted[(sorted.length - 1) >> 1] as number;
}

/** Build the exact payload sent to the model for `month`. Read-only. */
export function buildAgentContext(db: Database, month: string): AgentContext {
  const from = shiftMonth(month, -(TREND_MONTHS - 1));

  // --- month totals + category breakdown (mirrors summary.ts /month) --------

  const categoryRows = db
    .prepare(
      `SELECT t.category_id AS categoryId, c.name AS name, c.kind AS kind,
              SUM(t.amount_cents) AS sumCents, COUNT(*) AS count
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
        WHERE ${MONTH_FILTER_SQL}
        GROUP BY t.category_id
        ORDER BY ABS(SUM(t.amount_cents)) DESC, count DESC, name`
    )
    .all(month, month) as CategoryRow[];

  let income = 0;
  let expense = 0;
  let transfer = 0;
  let uncatCents = 0;
  let uncatCount = 0;
  for (const row of categoryRows) {
    if (row.categoryId === null) {
      uncatCents += row.sumCents;
      uncatCount += row.count;
    } else if (row.kind === "income") income += row.sumCents;
    else if (row.kind === "expense") expense += row.sumCents;
    else if (row.kind === "transfer") transfer += row.sumCents;
    else {
      // Same invariant as summary.ts: categories.kind has a CHECK constraint.
      // Fail loudly rather than send the model totals that silently drop a row.
      throw new Error(`Unbekannte kind "${row.kind}" für Kategorie ${row.categoryId}`);
    }
  }
  const saldo = income + expense;

  // --- trend over the last TREND_MONTHS months ------------------------------

  const trendRows = db
    .prepare(
      `SELECT substr(t.booking_date, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN c.kind = 'income' THEN t.amount_cents END), 0) AS income_cents,
              COALESCE(SUM(CASE WHEN c.kind = 'expense' THEN t.amount_cents END), 0) AS expense_cents
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
        WHERE ${MONTH_FILTER_SQL}
        GROUP BY month`
    )
    .all(from, month) as MonthRow[];
  const trendByMonth = new Map(trendRows.map((r) => [r.month, r]));
  const trend = monthRange(from, month).map((m) => {
    const row = trendByMonth.get(m);
    const income_cents = row?.income_cents ?? 0;
    const expense_cents = row?.expense_cents ?? 0;
    return { month: m, income_cents, expense_cents, saldo_cents: income_cents + expense_cents };
  });

  // --- counterparties -------------------------------------------------------
  // Outflows only (amount_cents < 0): the agent's job on this side is spending
  // patterns, and incoming counterparties are dominated by Noah's employer —
  // a name with no analytic value that we would rather not send at all.
  //
  // Grouped per month here, then folded twice below: once into the current
  // month's top list, once into the recurring detector. One query, because
  // both answers come from the same rows.

  const counterpartyRows = db
    .prepare(
      `SELECT t.counterparty AS counterparty,
              substr(t.booking_date, 1, 7) AS month,
              SUM(t.amount_cents) AS sumCents, COUNT(*) AS count
         FROM transactions t
        WHERE ${MONTH_FILTER_SQL} AND t.amount_cents < 0
        GROUP BY t.counterparty, month`
    )
    .all(from, month) as CounterpartyRow[];

  // Redaction happens before grouping, so two raw spellings that redact to the
  // same name (e.g. "SPOTIFY 123456" and "SPOTIFY 987654") merge into one
  // recurring entry instead of looking like two one-off charges.
  interface Agg {
    byMonth: Map<string, { sum: number; count: number }>;
  }
  const byName = new Map<string, Agg>();
  // Bookings without a usable counterparty are counted, never named.
  let unnamedSum = 0;
  let unnamedCount = 0;
  for (const row of counterpartyRows) {
    const name = redactCounterparty(row.counterparty);
    if (name === null) {
      if (row.month === month) {
        unnamedSum += row.sumCents;
        unnamedCount += row.count;
      }
      continue;
    }
    let agg = byName.get(name);
    if (!agg) {
      agg = { byMonth: new Map() };
      byName.set(name, agg);
    }
    const prev = agg.byMonth.get(row.month);
    if (prev) {
      prev.sum += row.sumCents;
      prev.count += row.count;
    } else {
      agg.byMonth.set(row.month, { sum: row.sumCents, count: row.count });
    }
  }

  const top_counterparties = [...byName.entries()]
    .map(([name, agg]) => {
      const current = agg.byMonth.get(month);
      return { name, sum_cents: current?.sum ?? 0, count: current?.count ?? 0 };
    })
    .filter((entry) => entry.count > 0)
    .sort((a, b) => a.sum_cents - b.sum_cents || a.name.localeCompare(b.name))
    .slice(0, TOP_COUNTERPARTIES);

  const recurring = [...byName.entries()]
    .filter(([, agg]) => agg.byMonth.size >= RECURRING_MIN_MONTHS)
    .map(([name, agg]) => {
      const months = [...agg.byMonth.keys()].sort();
      const first_month = months[0] as string;
      const last_month = months[months.length - 1] as string;
      const amounts = [...agg.byMonth.values()].map((v) => v.sum);
      return {
        name,
        months_seen: agg.byMonth.size,
        typical_cents: medianCents(amounts),
        latest_cents: agg.byMonth.get(last_month)?.sum ?? 0,
        first_month,
        last_month,
      };
    })
    .sort((a, b) => a.typical_cents - b.typical_cents || a.name.localeCompare(b.name));

  // --- goals ----------------------------------------------------------------
  // Recomputed with lib/goals-math against `month` as the current month, so the
  // agent reads exactly what GET /api/goals shows the UI for that month.

  const goalRows = db
    .prepare("SELECT id, name, target_cents, target_date FROM goals ORDER BY id")
    .all() as GoalRow[];
  const allocationRows = db
    .prepare("SELECT goal_id, month, amount_cents FROM goal_allocations")
    .all() as Array<{ goal_id: number; month: string; amount_cents: number }>;
  const allocByGoal = new Map<number, Array<{ month: string; amount_cents: number }>>();
  for (const row of allocationRows) {
    const list = allocByGoal.get(row.goal_id);
    if (list) list.push(row);
    else allocByGoal.set(row.goal_id, [row]);
  }

  const goals: AgentContextGoal[] = goalRows.map((goal) => {
    const allocations = allocByGoal.get(goal.id) ?? [];
    const savedCents = allocations.reduce((sum, a) => sum + a.amount_cents, 0);
    const remainingCents = Math.max(0, goal.target_cents - savedCents);
    const targetMonth = goal.target_date === null ? null : goal.target_date.slice(0, 7);
    const monthsRemaining =
      targetMonth === null
        ? null
        : remainingMonths(
            month,
            targetMonth,
            allocations.map((a) => a.month)
          );
    return {
      id: goal.id,
      name: goal.name,
      target_cents: goal.target_cents,
      target_date: goal.target_date,
      saved_cents: savedCents,
      remaining_cents: remainingCents,
      months_remaining: monthsRemaining,
      required_monthly_cents:
        monthsRemaining === null
          ? null
          : requiredMonthlyCents(goal.target_cents, savedCents, monthsRemaining),
    };
  });

  return {
    schema_version: 1,
    month,
    currency: "EUR",
    privacy_note:
      "Diese Nutzlast enthält bewusst keine Verwendungszwecke, IBANs, Kontonamen oder Buchungstage. " +
      "Frage nicht danach und behaupte nicht, sie zu kennen.",
    totals: {
      income_cents: income,
      expense_cents: expense,
      transfer_cents: transfer,
      uncategorized_cents: uncatCents,
      uncategorized_count: uncatCount,
      saldo_cents: saldo,
      savings_rate: savingsRate(income, saldo),
    },
    categories: categoryRows.map((row) => ({
      name: row.categoryId === null ? "Unkategorisiert" : (row.name as string),
      kind: row.kind,
      sum_cents: row.sumCents,
      count: row.count,
    })),
    trend,
    unnamed_outflow: { sum_cents: unnamedSum, count: unnamedCount },
    top_counterparties,
    recurring,
    goals,
  };
}
