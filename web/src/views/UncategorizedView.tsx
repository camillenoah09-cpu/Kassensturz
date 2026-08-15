import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { CategoryOptions } from "../components/CategoryOptions";
import { useI18n } from "../i18n/context";
import type { Category, CategoryKind, RuleField, Transaction } from "../lib/api";
import {
  createCategory,
  getCategories,
  getTransactions,
  patchTransactionCategory,
  postRule,
} from "../lib/api";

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

const RULE_FIELDS: RuleField[] = ["counterparty", "purpose", "both"];

// Order for the new-category form: expense is the common case.
const KIND_ORDER: CategoryKind[] = ["expense", "income", "transfer"];

export function UncategorizedView({ onDataChanged }: Props) {
  const { m, fmt } = useI18n();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Unmount guard for callbacks outside effects (handleCategoryCreated):
  // they set state after an await and must not do so once unmounted.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
        message: err instanceof Error ? err.message : m.common.unknownError,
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
      setActionError(err instanceof Error ? err.message : m.common.unknownError);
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
      setNotice(m.uncategorized.ruleApplied(applied));
      setDraft(null);
      await load();
      onDataChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : m.common.unknownError);
    } finally {
      setBusy(false);
    }
  }

  // After creating a category: reload the list so BOTH selects (assign + rule
  // form) see it immediately. If the reload fails, append the created one.
  async function handleCategoryCreated(created: Category) {
    setShowCategoryForm(false);
    setNotice(m.uncategorized.categoryCreated(fmt.category(created.name)));
    try {
      const fresh = await getCategories();
      if (!mountedRef.current) return;
      setCategories(fresh);
    } catch {
      if (!mountedRef.current) return;
      setCategories((prev) => (prev ? [...prev, created] : [created]));
    }
  }

  if (state.status === "loading") {
    return (
      <section>
        <h2>{m.uncategorized.title}</h2>
        <p className="state">{m.uncategorized.loading}</p>
      </section>
    );
  }

  if (state.status === "error") {
    return (
      <section>
        <h2>{m.uncategorized.title}</h2>
        <p className="state error">{m.common.loadError(state.message)}</p>
      </section>
    );
  }

  const cats = categories ?? [];

  return (
    <section>
      <div className="view-head">
        <h2>{m.uncategorized.titleWithCount(state.rows.length)}</h2>
        <button
          type="button"
          className="link"
          aria-expanded={showCategoryForm}
          onClick={() => {
            setShowCategoryForm((v) => !v);
            setNotice(null);
          }}
        >
          {m.uncategorized.newCategory}
        </button>
      </div>

      {showCategoryForm && (
        <NewCategoryForm
          onCreated={(c) => void handleCategoryCreated(c)}
          onCancel={() => setShowCategoryForm(false)}
        />
      )}

      {notice && <p className="notice">{notice}</p>}
      {actionError && <p className="state error">{m.common.error(actionError)}</p>}

      {state.rows.length === 0 ? (
        <p className="state">{m.uncategorized.empty}</p>
      ) : (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th>{m.common.date}</th>
                <th>{m.common.counterparty}</th>
                <th>{m.common.purpose}</th>
                <th className="amount">{m.common.amount}</th>
                <th>{m.uncategorized.assignCategory}</th>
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
        </div>
      )}
    </section>
  );
}

/**
 * Compact inline form to create a category (e.g. a transfer category like
 * „Kreditkarte (Aufladung)“). Owns its field/busy/error state; a 409
 * („Kategorie existiert bereits“) shows up as inline error.
 *
 * The name is stored exactly as typed — categories are user data, so this form
 * does not translate anything on the way in (see i18n/categories.ts).
 */
function NewCategoryForm({
  onCreated,
  onCancel,
}: {
  onCreated: (category: Category) => void;
  onCancel: () => void;
}) {
  const { m } = useI18n();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CategoryKind>("expense");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") return;
    setBusy(true);
    setError(null);
    try {
      const created = await createCategory({ name: trimmed, kind });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : m.common.unknownError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={handleSubmit}>
      <div className="form-row">
        <div>
          <label htmlFor="new-category-name">{m.common.name}</label>
          <input
            id="new-category-name"
            type="text"
            autoFocus
            size={26}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={m.uncategorized.categoryNamePlaceholder}
          />
        </div>
        <div>
          <label htmlFor="new-category-kind">{m.uncategorized.kind}</label>
          <select
            id="new-category-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as CategoryKind)}
          >
            {KIND_ORDER.map((k) => (
              <option key={k} value={k}>
                {m.categoryKind[k]}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="btn-primary"
          disabled={busy || name.trim() === ""}
        >
          {busy ? m.common.creating : m.uncategorized.createCategory}
        </button>
        <button type="button" className="link" onClick={onCancel}>
          {m.common.cancel}
        </button>
      </div>
      {error && <p className="state error">{m.common.error(error)}</p>}
    </form>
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
  const { m, fmt } = useI18n();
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
        <td className="amount">
          <span className={`amount-value ${t.amount_cents < 0 ? "neg" : "pos"}`}>
            {t.amount_cents < 0 ? (
              <ArrowDown size={14} strokeWidth={2} />
            ) : (
              <ArrowUp size={14} strokeWidth={2} />
            )}
            {fmt.cents(t.amount_cents)}
          </span>
        </td>
        <td>
          <select
            value=""
            disabled={busy}
            aria-label={m.uncategorized.assignCategory}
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
              {m.common.cancel}
            </button>
          ) : (
            <button type="button" className="link" onClick={onOpenRuleForm}>
              {m.uncategorized.createRule}
            </button>
          )}
        </td>
      </tr>
      {draft && (
        <tr className="rule-form-row">
          <td colSpan={6}>
            <form className="rule-form" onSubmit={onSubmitRule}>
              <div>
                <label htmlFor={`rule-field-${t.id}`}>{m.uncategorized.field}</label>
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
                  {RULE_FIELDS.map((f) => (
                    <option key={f} value={f}>
                      {m.ruleField[f]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`rule-pattern-${t.id}`}>
                  {m.uncategorized.pattern}{" "}
                  <span className="hint">{m.uncategorized.regexHint}</span>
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
                <label htmlFor={`rule-category-${t.id}`}>{m.common.category}</label>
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
                className="btn-primary"
                disabled={
                  busy ||
                  draft.categoryId === "" ||
                  draft.pattern.trim() === ""
                }
              >
                {busy ? m.common.creating : m.uncategorized.createRule}
              </button>
            </form>
          </td>
        </tr>
      )}
    </>
  );
}
