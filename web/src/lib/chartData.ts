// Pure row builders for the dashboard charts — kept free of React/Recharts so
// sign handling and month alignment are unit-testable.
//
// Sign convention (docs/api.md): expense sums arrive NEGATIVE. Charts plot the
// negation, NOT Math.abs — a normal expense month becomes positive, while a
// net-refund month dips below zero instead of masquerading as an expense.
// `0 - x` instead of `-x` keeps a zero sum as +0 (negating 0 yields -0).

import type { Lang } from "../i18n/messages";
import type { CategorySeries, MonthTotals } from "./api";
import { monthShortLabel } from "./month";

export interface BarRow {
  label: string; // short month label in the active language, e.g. "Jul 26"
  income: number; // cents, >= 0 per contract
  expense: number; // cents, negated expense sum (>= 0 for normal months)
}

/** Rows for the income/expense month-comparison bar chart. */
export function buildBarRows(totals: MonthTotals[], lang: Lang = "de"): BarRow[] {
  return totals.map((t) => ({
    label: monthShortLabel(t.month, lang),
    income: t.income_cents,
    expense: 0 - t.expense_cents,
  }));
}

/** One chart row per month; category values keyed by String(categoryId). */
export type TrendRow = { label: string } & Record<string, number | string>;

/** Rows for the category trend line chart over the given month range. */
export function buildTrendRows(
  range: string[],
  series: CategorySeries[],
  lang: Lang = "de",
): TrendRow[] {
  // Look up by month string instead of trusting index alignment — a series
  // with missing or re-ordered months still lands on the right data point,
  // and months absent from a series count as 0.
  const lookups = series.map((s) => ({
    key: String(s.categoryId),
    byMonth: new Map(s.months.map((m) => [m.month, m.sumCents])),
  }));
  return range.map((ym) => {
    const row: TrendRow = { label: monthShortLabel(ym, lang) };
    for (const { key, byMonth } of lookups) {
      row[key] = 0 - (byMonth.get(ym) ?? 0);
    }
    return row;
  });
}
