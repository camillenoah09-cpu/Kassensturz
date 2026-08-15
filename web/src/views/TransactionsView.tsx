import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { CategoryOptions } from "../components/CategoryOptions";
import { useI18n } from "../i18n/context";
import type { Category, Transaction } from "../lib/api";
import {
  getCategories,
  getTransactions,
  patchTransactionCategory,
} from "../lib/api";
import {
  categoryIdFromSelectValue,
  selectValueFromCategoryId,
} from "../lib/categorySelect";
import { currentMonth, shiftMonth } from "../lib/month";

interface Props {
  onDataChanged: () => void;
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Transaction[] };

export function TransactionsView({ onDataChanged }: Props) {
  const { m, fmt } = useI18n();
  const [month, setMonth] = useState<string>(currentMonth());
  const [allMonths, setAllMonths] = useState(false);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [categories, setCategories] = useState<Category[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  // Row ids with a PATCH in flight. While a row is saving, its editor stays
  // disabled and further submits are ignored — two overlapping PATCHes on the
  // SAME row could otherwise resolve out of order and leave stale data on
  // screen until the next reload. A Set (not a single id) because two
  // DIFFERENT rows may save concurrently, which is harmless.
  const [savingIds, setSavingIds] = useState<ReadonlySet<number>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    setEditingId(null);
    setActionError(null);
    (async () => {
      try {
        const [rows, cats] = await Promise.all([
          getTransactions(allMonths ? {} : { month }),
          getCategories(),
        ]);
        if (!cancelled) {
          setState({ status: "ready", rows });
          setCategories(cats);
        }
      } catch (err) {
        if (!cancelled) {
          setState({
            status: "error",
            message: err instanceof Error ? err.message : m.common.unknownError,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // `m` is deliberately not a dependency: it only supplies the fallback text
    // for an error, and re-running the request on a language switch would throw
    // away loaded rows for nothing.
  }, [month, allMonths]);

  // The editor closes on change (optimistic UX for a local API); the row is
  // replaced with the server response, which carries the fresh category_name.
  async function saveCategory(id: number, categoryId: number | null) {
    if (savingIds.has(id)) return; // in-flight guard: one PATCH per row
    setActionError(null);
    setSavingIds((prev) => new Set(prev).add(id));
    try {
      const updated = await patchTransactionCategory(id, categoryId);
      setState((prev) =>
        prev.status === "ready"
          ? {
              status: "ready",
              rows: prev.rows.map((r) => (r.id === id ? updated : r)),
            }
          : prev,
      );
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : m.common.unknownError);
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <section>
      <h2>{m.transactions.title}</h2>

      <div className="month-nav">
        <button
          type="button"
          className="step"
          onClick={() => setMonth((prev) => shiftMonth(prev, -1))}
          disabled={allMonths}
          aria-label={m.common.prevMonth}
        >
          <ChevronLeft size={16} strokeWidth={1.5} />
        </button>
        <span className="month">
          {allMonths ? m.transactions.allLabel : fmt.monthLabel(month)}
        </span>
        <button
          type="button"
          className="step"
          onClick={() => setMonth((prev) => shiftMonth(prev, 1))}
          disabled={allMonths}
          aria-label={m.common.nextMonth}
        >
          <ChevronRight size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          className="link"
          onClick={() => setAllMonths((v) => !v)}
        >
          {allMonths ? m.transactions.singleMonth : m.transactions.allMonths}
        </button>
      </div>

      {state.status === "loading" && (
        <p className="state">{m.transactions.loading}</p>
      )}

      {state.status === "error" && (
        <p className="state error">{m.common.loadError(state.message)}</p>
      )}

      {actionError && (
        <p className="state error">
          {m.transactions.categoryChangeFailed(actionError)}
        </p>
      )}

      {state.status === "ready" && state.rows.length === 0 && (
        <p className="state">
          {allMonths
            ? m.transactions.emptyAll
            : m.transactions.emptyMonth(fmt.monthLabel(month))}
        </p>
      )}

      {state.status === "ready" && state.rows.length > 0 && (
        <div className="card">
        <table>
          <thead>
            <tr>
              <th>{m.common.date}</th>
              <th>{m.common.counterparty}</th>
              <th>{m.common.purpose}</th>
              <th>{m.common.category}</th>
              <th className="amount">{m.common.amount}</th>
            </tr>
          </thead>
          <tbody>
            {state.rows.map((t) => (
              <tr key={t.id}>
                <td className="date">{t.booking_date}</td>
                <td className="counterparty" title={t.counterparty ?? ""}>
                  {t.counterparty ?? "—"}
                </td>
                <td className="purpose" title={t.purpose ?? ""}>
                  {t.purpose ?? "—"}
                </td>
                <td className="category">
                  {editingId === t.id && !savingIds.has(t.id) ? (
                    <select
                      autoFocus
                      aria-label={m.transactions.changeCategory}
                      defaultValue={selectValueFromCategoryId(t.category_id)}
                      onChange={(e) => {
                        setEditingId(null);
                        void saveCategory(
                          t.id,
                          categoryIdFromSelectValue(e.target.value),
                        );
                      }}
                      onBlur={() => setEditingId(null)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditingId(null);
                      }}
                    >
                      <CategoryOptions
                        categories={categories}
                        emptyLabel={m.transactions.noCategory}
                      />
                    </select>
                  ) : (
                    <button
                      type="button"
                      className="cell-edit"
                      title={m.transactions.changeCategory}
                      disabled={savingIds.has(t.id)}
                      onClick={() => {
                        setActionError(null);
                        setEditingId(t.id);
                      }}
                    >
                      {savingIds.has(t.id)
                        ? m.common.saving
                        : t.category_name === null
                          ? "—"
                          : fmt.category(t.category_name)}
                    </button>
                  )}
                </td>
                <td className="amount">
                  <span
                    className={`amount-value ${t.amount_cents < 0 ? "neg" : "pos"}`}
                  >
                    {t.amount_cents < 0 ? (
                      <ArrowDown size={14} strokeWidth={2} />
                    ) : (
                      <ArrowUp size={14} strokeWidth={2} />
                    )}
                    {fmt.cents(t.amount_cents)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}
