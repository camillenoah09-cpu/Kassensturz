import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  CategorySeries,
  CategorySum,
  MonthSummary,
  MonthTotals,
  YearSummary,
} from "../lib/api";
import {
  getCategorySeries,
  getMonthSummary,
  getMonthsSummary,
  getYearSummary,
} from "../lib/api";
import { formatCents, formatCentsAxis, formatSavingsRate } from "../lib/format";
import {
  currentMonth,
  lastMonths,
  monthLabel,
  monthName,
  monthShortLabel,
  shiftMonth,
} from "../lib/month";

interface Props {
  onGoToUncategorized: () => void;
}

// One dashboard load = the three month-scoped requests together, so the view
// switches atomically between months (no half-updated charts).
interface MonthData {
  summary: MonthSummary;
  totals: MonthTotals[]; // last 6 months, ascending
  series: CategorySeries[]; // expense categories over the same range
}

type LoadState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

const TREND_MONTHS = 6;
const TOP_CATEGORIES = 5;

// Chart colors: SVG attributes can't resolve CSS custom properties, so the
// amount colors mirror --amount-pos/--amount-neg from styles.css. The trend
// lines represent categories, not signs — deliberately neither red nor green.
const AMOUNT_POS = "#4cae6e";
const AMOUNT_NEG = "#e05c5c";
const LINE_COLORS = ["#7f9cc4", "#c9a35f", "#9a86c9", "#5fb0ad", "#b08bab"];

const CHART_GRID = "#2e323a";
const CHART_TICK = { fill: "#8b909a", fontSize: 11 } as const;
const TOOLTIP_STYLE = {
  backgroundColor: "#1d2026",
  border: "1px solid #2e323a",
  borderRadius: 4,
  fontSize: 12,
} as const;

// Tooltip values are cents; recharts types the value loosely, hence Number().
function tooltipCents(value: unknown): string {
  return formatCents(Number(value));
}

export function DashboardView({ onGoToUncategorized }: Props) {
  const [month, setMonth] = useState<string>(currentMonth());
  const [yearMode, setYearMode] = useState(false);
  const [monthState, setMonthState] = useState<LoadState<MonthData>>({
    status: "loading",
  });
  const [yearState, setYearState] = useState<LoadState<YearSummary>>({
    status: "loading",
  });

  const year = month.slice(0, 4);

  useEffect(() => {
    if (yearMode) return;
    let cancelled = false;
    setMonthState({ status: "loading" });
    const from = shiftMonth(month, -(TREND_MONTHS - 1));
    (async () => {
      try {
        const [summary, totals, series] = await Promise.all([
          getMonthSummary(month),
          getMonthsSummary(from, month),
          getCategorySeries(from, month, "expense"),
        ]);
        if (!cancelled) {
          setMonthState({ status: "ready", data: { summary, totals, series } });
        }
      } catch (err) {
        if (!cancelled) {
          setMonthState({
            status: "error",
            message: err instanceof Error ? err.message : "Unbekannter Fehler",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [month, yearMode]);

  useEffect(() => {
    if (!yearMode) return;
    let cancelled = false;
    setYearState({ status: "loading" });
    (async () => {
      try {
        const data = await getYearSummary(year);
        if (!cancelled) setYearState({ status: "ready", data });
      } catch (err) {
        if (!cancelled) {
          setYearState({
            status: "error",
            message: err instanceof Error ? err.message : "Unbekannter Fehler",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [year, yearMode]);

  return (
    <section>
      <div className="month-nav dash-nav">
        <button
          type="button"
          className="step"
          onClick={() => setMonth((m) => shiftMonth(m, yearMode ? -12 : -1))}
          aria-label={yearMode ? "Vorheriges Jahr" : "Vorheriger Monat"}
        >
          ‹
        </button>
        <span className="dash-period">
          {yearMode ? year : monthLabel(month)}
        </span>
        <button
          type="button"
          className="step"
          onClick={() => setMonth((m) => shiftMonth(m, yearMode ? 12 : 1))}
          aria-label={yearMode ? "Nächstes Jahr" : "Nächster Monat"}
        >
          ›
        </button>
        <button
          type="button"
          className="link"
          onClick={() => setYearMode((v) => !v)}
        >
          {yearMode ? "Monatsansicht" : "Jahr"}
        </button>
      </div>

      {yearMode ? (
        <YearView state={yearState} />
      ) : (
        <MonthView
          month={month}
          state={monthState}
          onGoToUncategorized={onGoToUncategorized}
        />
      )}
    </section>
  );
}

/* --- Month mode ---------------------------------------------------------- */

function MonthView({
  month,
  state,
  onGoToUncategorized,
}: {
  month: string;
  state: LoadState<MonthData>;
  onGoToUncategorized: () => void;
}) {
  if (state.status === "loading") {
    return <p className="state">Lade Monatsübersicht …</p>;
  }
  if (state.status === "error") {
    return <p className="state error">Fehler beim Laden: {state.message}</p>;
  }

  const { summary, totals, series } = state.data;
  const range = lastMonths(month, TREND_MONTHS);

  return (
    <>
      <MonthHeader summary={summary} onGoToUncategorized={onGoToUncategorized} />
      <div className="dash-grid">
        <div>
          <h3>Kategorien im {monthLabel(month)}</h3>
          <CategoryBars items={summary.byCategory} />
        </div>
        <div>
          <h3>Monatsvergleich (letzte {TREND_MONTHS} Monate)</h3>
          <MonthsBarChart totals={totals} />
        </div>
        <div className="dash-wide">
          <h3>
            Ausgaben-Trends (Top {TOP_CATEGORIES} Kategorien,{" "}
            {TREND_MONTHS} Monate)
          </h3>
          <CategoryTrendChart series={series} range={range} />
        </div>
      </div>
    </>
  );
}

function MonthHeader({
  summary: s,
  onGoToUncategorized,
}: {
  summary: MonthSummary;
  onGoToUncategorized: () => void;
}) {
  return (
    <div className="dash-head">
      <dl className="kpis">
        <div className="kpi">
          <dt>Einnahmen</dt>
          <dd className={s.income_cents > 0 ? "pos" : ""}>
            {formatCents(s.income_cents)}
          </dd>
        </div>
        <div className="kpi">
          <dt>Ausgaben</dt>
          <dd className={s.expense_cents < 0 ? "neg" : ""}>
            {formatCents(Math.abs(s.expense_cents))}
          </dd>
        </div>
        <div className="kpi">
          <dt>Saldo</dt>
          <dd
            className={
              s.saldo_cents < 0 ? "neg" : s.saldo_cents > 0 ? "pos" : ""
            }
          >
            {formatCents(s.saldo_cents)}
          </dd>
        </div>
        <div className="kpi">
          <dt>Sparquote</dt>
          <dd>{formatSavingsRate(s.savings_rate)}</dd>
        </div>
      </dl>
      <p className="dash-sub">Umbuchungen: {formatCents(s.transfer_cents)}</p>
      {s.uncategorized_count > 0 && (
        <button type="button" className="warn-link" onClick={onGoToUncategorized}>
          {s.uncategorized_count === 1
            ? `1 Buchung (${formatCents(s.uncategorized_cents)}) unkategorisiert`
            : `${s.uncategorized_count} Buchungen (${formatCents(s.uncategorized_cents)}) unkategorisiert`}{" "}
          — Zahlen unvollständig
        </button>
      )}
    </div>
  );
}

/* --- Category breakdown (plain CSS bars — denser than a chart) ------------ */

const GROUPS: Array<{ label: string; kind: CategorySum["kind"] }> = [
  { label: "Ausgaben", kind: "expense" },
  { label: "Einnahmen", kind: "income" },
  { label: "Umbuchungen", kind: "transfer" },
  { label: "Unkategorisiert", kind: null },
];

function CategoryBars({ items }: { items: CategorySum[] }) {
  if (items.length === 0) {
    return (
      <p className="state">
        Keine Buchungen in diesem Monat — am Monatsersten ist das normal.
      </p>
    );
  }
  // Bars are proportional to |sumCents| across the whole month, so the eye
  // can compare across groups. Red/green only on the amounts themselves.
  const max = Math.max(...items.map((c) => Math.abs(c.sumCents)));
  const groups = GROUPS.map((g) => ({
    label: g.label,
    items: items.filter((c) => c.kind === g.kind),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="cat-list">
      {groups.map((g) => (
        <div key={g.label} className="cat-group">
          <div className="cat-group-label">{g.label}</div>
          {g.items.map((c) => (
            <div key={c.categoryId ?? "none"} className="cat-row">
              <span className="cat-name" title={`${c.count} Buchungen`}>
                {c.name}
              </span>
              <span className="cat-bar">
                <span
                  className="cat-bar-fill"
                  style={{
                    width: `${max > 0 ? (Math.abs(c.sumCents) / max) * 100 : 0}%`,
                  }}
                />
              </span>
              <span
                className={`cat-amount ${
                  c.kind === "transfer" || c.kind === null
                    ? ""
                    : c.sumCents < 0
                      ? "neg"
                      : c.sumCents > 0
                        ? "pos"
                        : ""
                }`}
              >
                {formatCents(c.sumCents)}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/* --- Month comparison bar chart ------------------------------------------- */

function MonthsBarChart({ totals }: { totals: MonthTotals[] }) {
  const allZero = totals.every(
    (t) => t.income_cents === 0 && t.expense_cents === 0,
  );
  if (totals.length === 0 || allZero) {
    return (
      <p className="state">Keine Buchungen im Zeitraum — kein Vergleich möglich.</p>
    );
  }
  const rows = totals.map((t) => ({
    label: monthShortLabel(t.month),
    income: t.income_cents,
    expense: Math.abs(t.expense_cents), // magnitude; color carries the meaning
  }));
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
          <CartesianGrid stroke={CHART_GRID} vertical={false} />
          <XAxis
            dataKey="label"
            tick={CHART_TICK}
            axisLine={{ stroke: CHART_GRID }}
            tickLine={false}
          />
          <YAxis
            tick={CHART_TICK}
            axisLine={false}
            tickLine={false}
            width={52}
            tickFormatter={(v: number) => formatCentsAxis(v)}
          />
          <Tooltip
            formatter={tooltipCents}
            contentStyle={TOOLTIP_STYLE}
            labelStyle={{ color: "#8b909a" }}
            cursor={{ fill: "#23262d" }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} iconSize={10} />
          <Bar dataKey="income" name="Einnahmen" fill={AMOUNT_POS} />
          <Bar dataKey="expense" name="Ausgaben" fill={AMOUNT_NEG} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* --- Category trend line chart --------------------------------------------- */

function CategoryTrendChart({
  series,
  range,
}: {
  series: CategorySeries[];
  range: string[];
}) {
  // API sorts descending by total |sum| — the first five are the top eaters.
  const top = series.slice(0, TOP_CATEGORIES);
  if (top.length === 0) {
    return (
      <p className="state">
        Keine kategorisierten Ausgaben im Zeitraum — noch kein Trend.
      </p>
    );
  }
  // One row per month; series months are gapless and aligned to the range.
  const rows = range.map((ym, i) => {
    const row: Record<string, number | string> = { label: monthShortLabel(ym) };
    for (const s of top) {
      row[s.name] = Math.abs(s.months[i]?.sumCents ?? 0);
    }
    return row;
  });
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
          <CartesianGrid stroke={CHART_GRID} vertical={false} />
          <XAxis
            dataKey="label"
            tick={CHART_TICK}
            axisLine={{ stroke: CHART_GRID }}
            tickLine={false}
          />
          <YAxis
            tick={CHART_TICK}
            axisLine={false}
            tickLine={false}
            width={52}
            tickFormatter={(v: number) => formatCentsAxis(v)}
          />
          <Tooltip
            formatter={tooltipCents}
            contentStyle={TOOLTIP_STYLE}
            labelStyle={{ color: "#8b909a" }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} iconSize={10} />
          {top.map((s, i) => (
            <Line
              key={s.categoryId}
              type="monotone"
              dataKey={s.name}
              stroke={LINE_COLORS[i % LINE_COLORS.length]}
              strokeWidth={1.5}
              dot={false}
              activeDot={{ r: 3 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* --- Year mode ------------------------------------------------------------ */

function YearView({ state }: { state: LoadState<YearSummary> }) {
  if (state.status === "loading") {
    return <p className="state">Lade Jahresübersicht …</p>;
  }
  if (state.status === "error") {
    return <p className="state error">Fehler beim Laden: {state.message}</p>;
  }

  const y = state.data;
  return (
    <table className="year-table">
      <thead>
        <tr>
          <th>Monat</th>
          <th className="amount">Einnahmen</th>
          <th className="amount">Ausgaben</th>
          <th className="amount">Saldo</th>
        </tr>
      </thead>
      <tbody>
        {y.months.map((m) => (
          <tr key={m.month}>
            <td className="year-month">{monthName(m.month)}</td>
            <td className={`amount ${m.income_cents > 0 ? "pos" : ""}`}>
              {formatCents(m.income_cents)}
            </td>
            <td className={`amount ${m.expense_cents < 0 ? "neg" : ""}`}>
              {formatCents(Math.abs(m.expense_cents))}
            </td>
            <td
              className={`amount ${
                m.saldo_cents < 0 ? "neg" : m.saldo_cents > 0 ? "pos" : ""
              }`}
            >
              {formatCents(m.saldo_cents)}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="year-total">
          <td>Gesamt {y.year}</td>
          <td className={`amount ${y.income_cents > 0 ? "pos" : ""}`}>
            {formatCents(y.income_cents)}
          </td>
          <td className={`amount ${y.expense_cents < 0 ? "neg" : ""}`}>
            {formatCents(Math.abs(y.expense_cents))}
          </td>
          <td
            className={`amount ${
              y.saldo_cents < 0 ? "neg" : y.saldo_cents > 0 ? "pos" : ""
            }`}
          >
            {formatCents(y.saldo_cents)}
          </td>
        </tr>
        <tr>
          <td>Sparquote</td>
          <td className="amount" colSpan={3}>
            {formatSavingsRate(y.savings_rate)}
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
