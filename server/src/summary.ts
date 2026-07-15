import { Hono } from "hono";
import type { Context } from "hono";
import type { Database } from "better-sqlite3";
import { MONTH_FILTER_SQL, MONTH_RE, YEAR_RE, monthRange, monthSpan } from "./lib/months";

/**
 * Aggregation endpoints for the dashboard (Phase 2). Read-only, prepared
 * statements only, all money as integer cents. Month grouping is pure string
 * work: substr(booking_date, 1, 7) plus a sargable range filter — no Date
 * objects, no timezone math.
 *
 * Sign convention (docs/api.md): sums keep the transaction signs, so
 * expense_cents is a negative number. saldo_cents = income + expense;
 * 'transfer' and uncategorized bookings are excluded from both.
 */

const MAX_RANGE_MONTHS = 36;
const KINDS = new Set(["income", "expense", "transfer"]);

interface CategorySumRow {
  categoryId: number | null;
  name: string | null;
  kind: string | null;
  sumCents: number;
  count: number;
}

interface MonthKindRow {
  month: string;
  income_cents: number;
  expense_cents: number;
}

interface MonthTotals {
  month: string;
  income_cents: number;
  expense_cents: number;
  saldo_cents: number;
}

/**
 * savings_rate = saldo_cents / income_cents — a ratio, not money. Numerator
 * and denominator stay integers; the division is the one and only float step.
 * income_cents <= 0 -> null (0 = undefined ratio; negative income would make
 * the ratio meaningless).
 */
function savingsRate(incomeCents: number, saldoCents: number): number | null {
  if (incomeCents <= 0) return null;
  return saldoCents / incomeCents;
}

/** Parse optional accountId query param. Returns 400-response via `err` on garbage. */
function parseAccountId(c: Context): { accountId: number | null; err: string | null } {
  const raw = c.req.query("accountId");
  if (raw === undefined || raw === "") return { accountId: null, err: null };
  const id = Number(raw);
  if (!Number.isInteger(id)) {
    return { accountId: null, err: "accountId muss eine Zahl sein" };
  }
  return { accountId: id, err: null };
}

/** Validate a from/to month range incl. the 36-month cap. Returns error text or null. */
function validateRange(from: string | undefined, to: string | undefined): string | null {
  if (!from || !MONTH_RE.test(from)) return "from muss das Format YYYY-MM haben";
  if (!to || !MONTH_RE.test(to)) return "to muss das Format YYYY-MM haben";
  if (from > to) return "from darf nicht nach to liegen";
  if (monthSpan(from, to) > MAX_RANGE_MONTHS) {
    return `Bereich zu groß (max. ${MAX_RANGE_MONTHS} Monate)`;
  }
  return null;
}

/** Per-month income/expense sums in [from, to], gaps filled with zeros. */
function monthTotals(
  db: Database,
  from: string,
  to: string,
  accountId: number | null
): MonthTotals[] {
  const params: (string | number)[] = [from, to];
  let sql = `
    SELECT substr(t.booking_date, 1, 7) AS month,
           COALESCE(SUM(CASE WHEN c.kind = 'income' THEN t.amount_cents END), 0) AS income_cents,
           COALESCE(SUM(CASE WHEN c.kind = 'expense' THEN t.amount_cents END), 0) AS expense_cents
      FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${MONTH_FILTER_SQL}`;
  if (accountId !== null) {
    sql += " AND t.account_id = ?";
    params.push(accountId);
  }
  sql += " GROUP BY month";
  const rows = db.prepare(sql).all(...params) as MonthKindRow[];
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return monthRange(from, to).map((month) => {
    const row = byMonth.get(month);
    const income_cents = row?.income_cents ?? 0;
    const expense_cents = row?.expense_cents ?? 0;
    return { month, income_cents, expense_cents, saldo_cents: income_cents + expense_cents };
  });
}

/** Build the /api/summary sub-app around an already-migrated database. */
export function createSummaryRoutes(db: Database): Hono {
  const app = new Hono();

  // --- GET /api/summary/month?month=YYYY-MM&accountId? ------------------------

  app.get("/month", (c) => {
    const month = c.req.query("month");
    if (!month || !MONTH_RE.test(month)) {
      return c.json({ error: "month muss das Format YYYY-MM haben" }, 400);
    }
    const { accountId, err } = parseAccountId(c);
    if (err) return c.json({ error: err }, 400);

    const params: (string | number)[] = [month, month];
    let sql = `
      SELECT t.category_id AS categoryId, c.name AS name, c.kind AS kind,
             SUM(t.amount_cents) AS sumCents, COUNT(*) AS count
        FROM transactions t
        LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${MONTH_FILTER_SQL}`;
    if (accountId !== null) {
      sql += " AND t.account_id = ?";
      params.push(accountId);
    }
    // NULL category_ids group into a single row (SQLite treats NULLs as equal
    // in GROUP BY) -> the "Unkategorisiert" entry.
    sql += `
       GROUP BY t.category_id
       ORDER BY ABS(SUM(t.amount_cents)) DESC, count DESC, name`;
    const rows = db.prepare(sql).all(...params) as CategorySumRow[];

    // Totals derive from the same rows as byCategory — the dashboard numbers
    // can never disagree with the breakdown. Integer arithmetic throughout.
    let income = 0;
    let expense = 0;
    let transfer = 0;
    let uncatCents = 0;
    let uncatCount = 0;
    for (const row of rows) {
      if (row.categoryId === null) {
        uncatCents += row.sumCents;
        uncatCount += row.count;
      } else if (row.kind === "income") income += row.sumCents;
      else if (row.kind === "expense") expense += row.sumCents;
      else if (row.kind === "transfer") transfer += row.sumCents;
      else {
        // Invariant: categories.kind has a CHECK constraint on exactly these
        // three values. Fail loudly (500 via onError) rather than silently
        // dropping a row from the totals while it still shows in byCategory.
        throw new Error(`Unbekannte kind "${row.kind}" für Kategorie ${row.categoryId}`);
      }
    }
    const saldo = income + expense;

    const byCategory = rows.map((row) =>
      row.categoryId === null
        ? { categoryId: null, name: "Unkategorisiert", kind: null, sumCents: row.sumCents, count: row.count }
        : { categoryId: row.categoryId, name: row.name, kind: row.kind, sumCents: row.sumCents, count: row.count }
    );

    return c.json({
      month,
      income_cents: income,
      expense_cents: expense,
      transfer_cents: transfer,
      uncategorized_cents: uncatCents,
      uncategorized_count: uncatCount,
      saldo_cents: saldo,
      savings_rate: savingsRate(income, saldo),
      byCategory,
    });
  });

  // --- GET /api/summary/months?from&to&accountId? -----------------------------

  app.get("/months", (c) => {
    const from = c.req.query("from");
    const to = c.req.query("to");
    const rangeErr = validateRange(from, to);
    if (rangeErr) return c.json({ error: rangeErr }, 400);
    const { accountId, err } = parseAccountId(c);
    if (err) return c.json({ error: err }, 400);
    return c.json(monthTotals(db, from as string, to as string, accountId));
  });

  // --- GET /api/summary/categories?from&to&kind?&accountId? -------------------

  app.get("/categories", (c) => {
    const from = c.req.query("from");
    const to = c.req.query("to");
    const rangeErr = validateRange(from, to);
    if (rangeErr) return c.json({ error: rangeErr }, 400);
    const kind = c.req.query("kind") ?? "expense";
    if (!KINDS.has(kind)) {
      return c.json({ error: "kind muss 'income', 'expense' oder 'transfer' sein" }, 400);
    }
    const { accountId, err } = parseAccountId(c);
    if (err) return c.json({ error: err }, 400);

    const params: (string | number)[] = [kind, from as string, to as string];
    let sql = `
      SELECT t.category_id AS categoryId, c.name AS name, c.kind AS kind,
             substr(t.booking_date, 1, 7) AS month, SUM(t.amount_cents) AS sumCents
        FROM transactions t
        JOIN categories c ON c.id = t.category_id
       WHERE c.kind = ? AND ${MONTH_FILTER_SQL}`;
    if (accountId !== null) {
      sql += " AND t.account_id = ?";
      params.push(accountId);
    }
    sql += " GROUP BY t.category_id, month";
    const rows = db.prepare(sql).all(...params) as Array<{
      categoryId: number;
      name: string;
      kind: string;
      month: string;
      sumCents: number;
    }>;

    // Pivot rows -> one series per category, gaps filled with zeros.
    const range = monthRange(from as string, to as string);
    const series = new Map<
      number,
      { categoryId: number; name: string; kind: string; totalAbs: number; byMonth: Map<string, number> }
    >();
    for (const row of rows) {
      let entry = series.get(row.categoryId);
      if (!entry) {
        entry = {
          categoryId: row.categoryId,
          name: row.name,
          kind: row.kind,
          totalAbs: 0,
          byMonth: new Map(),
        };
        series.set(row.categoryId, entry);
      }
      entry.byMonth.set(row.month, row.sumCents);
      entry.totalAbs += Math.abs(row.sumCents);
    }
    const result = [...series.values()]
      .sort((a, b) => b.totalAbs - a.totalAbs || a.name.localeCompare(b.name))
      .map((entry) => ({
        categoryId: entry.categoryId,
        name: entry.name,
        kind: entry.kind,
        months: range.map((month) => ({ month, sumCents: entry.byMonth.get(month) ?? 0 })),
      }));
    return c.json(result);
  });

  // --- GET /api/summary/year?year=YYYY&accountId? ------------------------------

  app.get("/year", (c) => {
    const year = c.req.query("year");
    if (!year || !YEAR_RE.test(year)) {
      return c.json({ error: "year muss das Format YYYY haben" }, 400);
    }
    const { accountId, err } = parseAccountId(c);
    if (err) return c.json({ error: err }, 400);

    const months = monthTotals(db, `${year}-01`, `${year}-12`, accountId);
    let income = 0;
    let expense = 0;
    for (const m of months) {
      income += m.income_cents;
      expense += m.expense_cents;
    }
    const saldo = income + expense;
    return c.json({
      year,
      months,
      income_cents: income,
      expense_cents: expense,
      saldo_cents: saldo,
      savings_rate: savingsRate(income, saldo),
    });
  });

  return app;
}
