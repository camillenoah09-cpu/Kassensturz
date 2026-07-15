import { useEffect, useState } from "react";
import type { Transaction } from "../lib/api";
import { getTransactions } from "../lib/api";
import { formatCents } from "../lib/format";
import { currentMonth, monthLabel, shiftMonth } from "../lib/month";

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Transaction[] };

export function TransactionsView() {
  const [month, setMonth] = useState<string>(currentMonth());
  const [allMonths, setAllMonths] = useState(false);
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    (async () => {
      try {
        const rows = await getTransactions(allMonths ? {} : { month });
        if (!cancelled) setState({ status: "ready", rows });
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
          ‹
        </button>
        <span className="month">{allMonths ? "Alle" : monthLabel(month)}</span>
        <button
          type="button"
          className="step"
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
          disabled={allMonths}
          aria-label="Nächster Monat"
        >
          ›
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

      {state.status === "ready" && state.rows.length === 0 && (
        <p className="state">
          {allMonths
            ? "Noch keine Transaktionen — importiere einen CSV-Export unter Import."
            : `Keine Buchungen im ${monthLabel(month)}. Am Monatsersten ist das normal — oder es fehlt noch ein Import.`}
        </p>
      )}

      {state.status === "ready" && state.rows.length > 0 && (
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
                <td className="category">{t.category_name ?? "—"}</td>
                <td
                  className={`amount ${t.amount_cents < 0 ? "neg" : "pos"}`}
                >
                  {formatCents(t.amount_cents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
