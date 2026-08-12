import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { CategoryOptions } from "../components/CategoryOptions";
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
import { formatCents } from "../lib/format";
import { currentMonth, monthLabel, shiftMonth } from "../lib/month";

interface Props {
  onDataChanged: () => void;
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Transaction[] };

export function TransactionsView({ onDataChanged }: Props) {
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
            message: err instanceof Error ? err.message : "Unbekannter Fehler",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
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
      setActionError(err instanceof Error ? err.message : "Unbekannter Fehler");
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
      <h2>Transaktionen</h2>

      <div className="month-nav">
        <button
          type="button"
          className="step"
          onClick={() => setMonth((m) => shiftMonth(m, -1))}
          disabled={allMonths}
          aria-label="Vorheriger Monat"
        >
          <ChevronLeft size={16} strokeWidth={1.5} />
        </button>
        <span className="month">{allMonths ? "Alle" : monthLabel(month)}</span>
        <button
          type="button"
          className="step"
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
          disabled={allMonths}
          aria-label="Nächster Monat"
        >
          <ChevronRight size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          className="link"
          onClick={() => setAllMonths((v) => !v)}
        >
          {allMonths ? "Nur einen Monat zeigen" : "Alle Monate"}
        </button>
      </div>

      {state.status === "loading" && <p className="state">Lade Buchungen …</p>}

      {state.status === "error" && (
        <p className="state error">Fehler beim Laden: {state.message}</p>
      )}

      {actionError && (
        <p className="state error">
          Kategorie konnte nicht geändert werden: {actionError}
        </p>
      )}

      {state.status === "ready" && state.rows.length === 0 && (
        <p className="state">
          {allMonths
            ? "Noch keine Transaktionen — importiere einen CSV-Export unter Import."
            : `Keine Buchungen im ${monthLabel(month)}. Am Monatsersten ist das normal — oder es fehlt noch ein Import.`}
        </p>
      )}

      {state.status === "ready" && state.rows.length > 0 && (
        <div className="card">
        <table>
          <thead>
            <tr>
              <th>Datum</th>
              <th>Gegenpartei</th>
              <th>Verwendungszweck</th>
              <th>Kategorie</th>
              <th className="amount">Betrag</th>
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
                      aria-label="Kategorie ändern"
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
                        emptyLabel="— keine —"
                      />
                    </select>
                  ) : (
                    <button
                      type="button"
                      className="cell-edit"
                      title="Kategorie ändern"
                      disabled={savingIds.has(t.id)}
                      onClick={() => {
                        setActionError(null);
                        setEditingId(t.id);
                      }}
                    >
                      {savingIds.has(t.id)
                        ? "Speichere …"
                        : (t.category_name ?? "—")}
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
                    {formatCents(t.amount_cents)}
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
