import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  PiggyBank,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import { buildBarRows, buildTrendRows } from "../lib/chartData";
import {
  amountClass,
  formatCents,
  formatCentsAxis,
  formatSavingsRate,
} from "../lib/format";
import {
  currentMonth,
  lastMonths,
  monthLabel,
  monthName,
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
  range: string[]; // the same 6 months as "YYYY-MM", ascending
}

type LoadState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

const TREND_MONTHS = 6;
const TOP_CATEGORIES = 5;

// Chart colors: SVG attributes can't resolve CSS custom properties, so these
// mirror the literal token hex values from tokens.css. No new hues — every
// constant below is a token value, or (for the trend lines) that same value
// at a different alpha.
const DATA_PRIMARY = "#0a0a0a"; // --data-primary — main series (Einnahmen)
const DATA_SECONDARY = "#d4d4d4"; // --data-secondary — comparison series (Ausgaben)
// Category trend lines are not signed amounts, so they never touch --pos/--neg.
// All five are --data-primary at falling opacity — darkest for the top
// category, fading out for the rest (pure alpha, same hue throughout).
const LINE_COLORS = [
  "rgba(10, 10, 10, 1)",
  "rgba(10, 10, 10, 0.65)",
  "rgba(10, 10, 10, 0.45)",
  "rgba(10, 10, 10, 0.3)",
  "rgba(10, 10, 10, 0.2)",
];

const CHART_GRID = "#e5e5e5"; // --hairline
const CHART_TICK = { fill: "#a3a3a3", fontSize: 11, fontWeight: 500 } as const; // --ink-faint
const TOOLTIP_STYLE = {
  backgroundColor: "#0a0a0a", // --ink
  border: "none",
  borderRadius: 999, // --r-pill
  padding: "6px 14px",
  fontSize: 12,
  fontWeight: 600,
} as const;
const TOOLTIP_TEXT = {
  color: "#ffffff", // --inverse
  fontVariantNumeric: "tabular-nums",
} as const;

// Tooltip values are cents; recharts types the value loosely, hence Number().
function tooltipCents(value: unknown): string {
  return formatCents(Number(value));
}

/** Small sign arrow, ≤14px, colored via currentColor from the parent's pos/neg class. */
function SignArrow({ cents }: { cents: number }) {
  if (cents > 0) return <ArrowUp size={14} strokeWidth={2} />;
  if (cents < 0) return <ArrowDown size={14} strokeWidth={2} />;
  return null;
}

function AmountValue({ cents }: { cents: number }) {
  return (
    <span className={`amount-value ${amountClass(cents)}`}>
      <SignArrow cents={cents} />
      {formatCents(cents)}
    </span>
  );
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
    // Single source for the 6-month window; requests and charts share it.
    const range = lastMonths(month, TREND_MONTHS);
    const from = range[0]!; // lastMonths(count >= 1) is never empty
    (async () => {
      try {
        const [summary, totals, series] = await Promise.all([
          getMonthSummary(month),
          getMonthsSummary(from, month),
          getCategorySeries(from, month, "expense"),
        ]);
        if (!cancelled) {
          setMonthState({
            status: "ready",
            data: { summary, totals, series, range },
          });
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
          <ChevronLeft size={16} strokeWidth={1.5} />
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
          <ChevronRight size={16} strokeWidth={1.5} />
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

  const { summary, totals, series, range } = state.data;

  return (
    <>
      <MonthHeader summary={summary} onGoToUncategorized={onGoToUncategorized} />
      <div className="dash-grid">
        <div className="card chart-card">
          <div className="card-head">
            <h3 className="card-title">Kategorien im {monthLabel(month)}</h3>
          </div>
          <CategoryBars items={summary.byCategory} />
        </div>
        <div className="card chart-card">
          <div className="card-head">
            <h3 className="card-title">Monatsvergleich</h3>
            <div className="chart-legend">
              <span className="legend-item">
                <span className="legend-dot" style={{ background: DATA_PRIMARY }} />
                Einnahmen
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ background: DATA_SECONDARY }} />
                Ausgaben
              </span>
            </div>
          </div>
          <MonthsBarChart totals={totals} />
        </div>
        <div className="card chart-card dash-wide">
          <div className="card-head">
            <h3 className="card-title">
              Ausgaben-Trends (Top {TOP_CATEGORIES}, {TREND_MONTHS} Monate)
            </h3>
            <div className="chart-legend">
              {series.slice(0, TOP_CATEGORIES).map((s, i) => (
                <span className="legend-item" key={s.categoryId}>
                  <span
                    className="legend-dot"
                    style={{ background: LINE_COLORS[i % LINE_COLORS.length] }}
                  />
                  {truncateLabel(s.name)}
                </span>
              ))}
            </div>
          </div>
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
      <dl className="stat-grid">
        <div className="stat-card">
          <span className="stat-icon">
            <TrendingUp size={18} strokeWidth={1.5} />
          </span>
          <dd className="stat-value">
            <AmountValue cents={s.income_cents} />
          </dd>
          <dt className="stat-label">Einnahmen</dt>
        </div>
        <div className="stat-card">
          <span className="stat-icon">
            <TrendingDown size={18} strokeWidth={1.5} />
          </span>
          {/* Contract: expense_cents <= 0. Negation shows the magnitude in
              amount-red; unlike Math.abs it stays honest if that ever breaks. */}
          <dd className="stat-value">
            <AmountValue cents={-s.expense_cents} />
          </dd>
          <dt className="stat-label">Ausgaben</dt>
        </div>
        <div className="stat-card featured">
          <span className="stat-icon">
            <Wallet size={18} strokeWidth={1.5} />
          </span>
          <dd className="stat-value">
            <AmountValue cents={s.saldo_cents} />
          </dd>
          <dt className="stat-label">Saldo</dt>
          <span className="stat-affordance" aria-hidden="true">
            <ArrowRight size={14} strokeWidth={2} />
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-icon">
            <PiggyBank size={18} strokeWidth={1.5} />
          </span>
          <dd className="stat-value">{formatSavingsRate(s.savings_rate)}</dd>
          <dt className="stat-label">Sparquote</dt>
        </div>
      </dl>
      <p className="dash-sub">Umbuchungen: {formatCents(s.transfer_cents)}</p>
      {s.uncategorized_count > 0 && (
        <button type="button" className="warn-link" onClick={onGoToUncategorized}>
          <AlertTriangle size={14} strokeWidth={1.5} />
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
                    : amountClass(c.sumCents)
                }`}
              >
                {c.kind !== "transfer" && c.kind !== null && (
                  <SignArrow cents={c.sumCents} />
                )}{" "}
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
  const rows = buildBarRows(totals);
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart
          data={rows}
          margin={{ top: 4, right: 4, bottom: 0, left: 4 }}
          barGap={6}
          barCategoryGap={20}
        >
          <CartesianGrid stroke={CHART_GRID} vertical={false} strokeDasharray="4 4" />
          <XAxis
            dataKey="label"
            tick={CHART_TICK}
            axisLine={false}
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
            labelStyle={TOOLTIP_TEXT}
            itemStyle={TOOLTIP_TEXT}
            cursor={{ fill: "#f5f5f5" }}
          />
          <Bar dataKey="income" name="Einnahmen" fill={DATA_PRIMARY} barSize={8} radius={[4, 4, 4, 4]} />
          <Bar dataKey="expense" name="Ausgaben" fill={DATA_SECONDARY} barSize={8} radius={[4, 4, 4, 4]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* --- Category trend line chart --------------------------------------------- */

// The 5-line chart carries only one data token (--data-primary) at falling
// opacity, so the 5 categories are told apart via the legend in the card
// head (built from the same LINE_COLORS) rather than a Recharts <Legend>,
// which would render below the chart instead of next to the title.
function truncateLabel(name: string, max = 16): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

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
  const rows = buildTrendRows(range, top);
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
          <CartesianGrid stroke={CHART_GRID} vertical={false} strokeDasharray="4 4" />
          <XAxis
            dataKey="label"
            tick={CHART_TICK}
            axisLine={false}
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
            labelStyle={TOOLTIP_TEXT}
            itemStyle={TOOLTIP_TEXT}
          />
          {top.map((s, i) => (
            <Line
              key={s.categoryId}
              type="monotone"
              // Keyed by id, not name — a category named "label" (or any
              // duplicate name) must not collide with the row's month label.
              dataKey={String(s.categoryId)}
              name={s.name}
              stroke={LINE_COLORS[i % LINE_COLORS.length]}
              strokeWidth={i === 0 ? 2 : 1.5}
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
    <div className="card">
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
              <td className="amount">
                <AmountValue cents={m.income_cents} />
              </td>
              <td className="amount">
                <AmountValue cents={-m.expense_cents} />
              </td>
              <td className="amount">
                <AmountValue cents={m.saldo_cents} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="year-total">
            <td>Gesamt {y.year}</td>
            <td className="amount">
              <AmountValue cents={y.income_cents} />
            </td>
            <td className="amount">
              <AmountValue cents={-y.expense_cents} />
            </td>
            <td className="amount">
              <AmountValue cents={y.saldo_cents} />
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
    </div>
  );
}
