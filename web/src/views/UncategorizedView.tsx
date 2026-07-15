import { useCallback, useEffect, useState } from "react";
import type { Category, RuleField, Transaction } from "../lib/api";
import {
  getCategories,
  getTransactions,
  patchTransactionCategory,
  postRule,
} from "../lib/api";
import { formatCents } from "../lib/format";

interface Props {
  onDataChanged: () => void;
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Transaction[] };

interface RuleDraft {
  transactionId: number;
  field: RuleField;
  pattern: string;
  categoryId: string; // select value; "" = not chosen yet
}

const KIND_LABEL: Record<Category["kind"], string> = {
  income: "Einnahme",
  expense: "Ausgabe",
  transfer: "Umbuchung",
};

const FIELD_LABEL: Record<RuleField, string> = {
  counterparty: "Gegenpartei",
  purpose: "Verwendungszweck",
  both: "Beides",
};

/** Shared option list for both category selects (assign + rule form). */
function CategoryOptions({ categories }: { categories: Category[] }) {
  return (
    <>
      <option value="">Wählen …</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} ({KIND_LABEL[c.kind]})
        </option>
      ))}
    </>
  );
}

export function UncategorizedView({ onDataChanged }: Props) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (signal?: { cancelled: boolean }) => {
    setState({ status: "loading" });
    try {
      const [rows, cats] = await Promise.all([
        getTransactions({ uncategorized: true }),
        getCategories(),
      ]);
      if (signal?.cancelled) return;
      setState({ status: "ready", rows });
      setCategories(cats);
    } catch (err) {
      if (signal?.cancelled) return;
      setState({
        status: "error",
        message: err instanceof Error ? err.message : "Unbekannter Fehler",
      });
    }
  }, []);

  useEffect(() => {
    const signal = { cancelled: false };
    void load(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [load]);

  async function assignCategory(transactionId: number, categoryId: number) {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      await patchTransactionCategory(transactionId, categoryId);
      setState((prev) =>
        prev.status === "ready"
          ? { status: "ready", rows: prev.rows.filter((t) => t.id !== transactionId) }
          : prev,
      );
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unbekannter Fehler");
    } finally {
      setBusy(false);
    }
  }

  function openRuleForm(t: Transaction) {
    setActionError(null);
    setNotice(null);
    setDraft({
      transactionId: t.id,
      field: "counterparty",
      pattern: t.counterparty ?? "",
      categoryId: "",
    });
  }

  async function submitRule(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || draft.categoryId === "" || draft.pattern.trim() === "") return;
    setBusy(true);
    setActionError(null);
    try {
      const { applied } = await postRule({
        field: draft.field,
        pattern: draft.pattern.trim(),
        categoryId: Number(draft.categoryId),
      });
      setNotice(
        applied === 1
          ? "Regel angewendet auf 1 Buchung."
          : `Regel angewendet auf ${applied} Buchungen.`,
      );
      setDraft(null);
      await load();
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unbekannter Fehler");
    } finally {
      setBusy(false);
    }
  }

  if (state.status === "loading") {
    return (
      <section>
        <h2>Unkategorisiert</h2>
        <p className="state">Lade unkategorisierte Buchungen …</p>
      </section>
    );
  }

  if (state.status === "error") {
    return (
      <section>
        <h2>Unkategorisiert</h2>
        <p className="state error">Fehler beim Laden: {state.message}</p>
      </section>
    );
  }

  const cats = categories ?? [];

  return (
    <section>
      <h2>Unkategorisiert ({state.rows.length})</h2>

      {notice && <p className="notice">{notice}</p>}
      {actionError && <p className="state error">Fehler: {actionError}</p>}

      {state.rows.length === 0 ? (
        <p className="state">
          Alles kategorisiert — die Queue ist leer. Neue Buchungen landen hier
          nach dem nächsten Import, falls keine Regel greift.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Datum</th>
              <th>Gegenpartei</th>
              <th>Verwendungszweck</th>
              <th className="amount">Betrag</th>
              <th>Kategorie zuweisen</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {state.rows.map((t) => (
              <RowWithForm
                key={t.id}
                transaction={t}
                categories={cats}
                busy={busy}
                draft={draft?.transactionId === t.id ? draft : null}
                onAssign={(categoryId) => void assignCategory(t.id, categoryId)}
                onOpenRuleForm={() => openRuleForm(t)}
                onCloseRuleForm={() => setDraft(null)}
                onDraftChange={setDraft}
                onSubmitRule={submitRule}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

interface RowProps {
  transaction: Transaction;
  categories: Category[];
  busy: boolean;
  draft: RuleDraft | null;
  onAssign: (categoryId: number) => void;
  onOpenRuleForm: () => void;
  onCloseRuleForm: () => void;
  onDraftChange: (draft: RuleDraft) => void;
  onSubmitRule: (e: React.FormEvent) => void;
}

function RowWithForm({
  transaction: t,
  categories,
  busy,
  draft,
  onAssign,
  onOpenRuleForm,
  onCloseRuleForm,
  onDraftChange,
  onSubmitRule,
}: RowProps) {
  return (
    <>
      <tr>
        <td className="date">{t.booking_date}</td>
        <td className="counterparty" title={t.counterparty ?? ""}>
          {t.counterparty ?? "—"}
        </td>
        <td className="purpose" title={t.purpose ?? ""}>
          {t.purpose ?? "—"}
        </td>
        <td className={`amount ${t.amount_cents < 0 ? "neg" : "pos"}`}>
          {formatCents(t.amount_cents)}
        </td>
        <td>
          <select
            value=""
            disabled={busy}
            aria-label="Kategorie zuweisen"
            onChange={(e) => {
              if (e.target.value !== "") onAssign(Number(e.target.value));
            }}
          >
            <CategoryOptions categories={categories} />
          </select>
        </td>
        <td>
          {draft ? (
            <button type="button" className="link" onClick={onCloseRuleForm}>
              Abbrechen
            </button>
          ) : (
            <button type="button" className="link" onClick={onOpenRuleForm}>
              Regel anlegen
            </button>
          )}
        </td>
      </tr>
      {draft && (
        <tr className="rule-form-row">
          <td colSpan={6}>
            <form className="rule-form" onSubmit={onSubmitRule}>
              <div>
                <label htmlFor={`rule-field-${t.id}`}>Feld</label>
                <select
                  id={`rule-field-${t.id}`}
                  value={draft.field}
                  onChange={(e) =>
                    onDraftChange({
                      ...draft,
                      field: e.target.value as RuleField,
                    })
                  }
                >
                  {(Object.keys(FIELD_LABEL) as RuleField[]).map((f) => (
                    <option key={f} value={f}>
                      {FIELD_LABEL[f]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`rule-pattern-${t.id}`}>
                  Muster <span className="hint">(/…/ für Regex)</span>
                </label>
                <input
                  id={`rule-pattern-${t.id}`}
                  type="text"
                  size={30}
                  value={draft.pattern}
                  onChange={(e) =>
                    onDraftChange({ ...draft, pattern: e.target.value })
                  }
                />
              </div>
              <div>
                <label htmlFor={`rule-category-${t.id}`}>Kategorie</label>
                <select
                  id={`rule-category-${t.id}`}
                  value={draft.categoryId}
                  onChange={(e) =>
                    onDraftChange({ ...draft, categoryId: e.target.value })
                  }
                >
                  <CategoryOptions categories={categories} />
                </select>
              </div>
              <button
                type="submit"
                className="action"
                disabled={
                  busy ||
                  draft.categoryId === "" ||
                  draft.pattern.trim() === ""
                }
              >
                {busy ? "Lege an …" : "Regel anlegen"}
              </button>
            </form>
          </td>
        </tr>
      )}
    </>
  );
}
