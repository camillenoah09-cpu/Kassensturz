import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { GoalView as Goal } from "../lib/api";
import {
  createGoal,
  deleteGoal,
  getGoals,
  getMonthSummary,
  patchGoal,
  putAllocation,
} from "../lib/api";
import {
  amountClass,
  centsToInput,
  formatCents,
  formatPercent,
} from "../lib/format";
import { monthsNeeded, projectedTargetMonth } from "../lib/goalsMath";
import { currentMonth, monthLabel, monthLabelFromDate } from "../lib/month";
import { parseEuroToCents } from "../lib/parseEuro";

/**
 * „Was muss ich monatlich zurücklegen?" — the phase-3 screen.
 *
 * Division of labour (docs/api.md): every rate, progress and remaining-month
 * value is computed by the server and only rendered here. The single exception
 * is the what-if input, which uses the verbatim client port in lib/goalsMath.ts
 * so it never fires a request per keystroke.
 */

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; goals: Goal[] };

interface GoalFormValues {
  name: string;
  targetCents: number;
  targetDate: string | null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Unbekannter Fehler";
}

/** Small sign arrow, ≤14px, colored via currentColor from the parent's pos/neg class. */
function SignArrow({ cents }: { cents: number }) {
  if (cents > 0) return <ArrowUp size={14} strokeWidth={2} />;
  if (cents < 0) return <ArrowDown size={14} strokeWidth={2} />;
  return null;
}

export function GoalsView() {
  // Frozen for the lifetime of the view: every remaining-month figure on screen
  // must refer to the same month, even if the tab lives past midnight on the 1st.
  const [month] = useState(currentMonth());
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [surplusCents, setSurplusCents] = useState<number | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  // Goal ids with a write in flight. A Set, not one id: two different goals may
  // save concurrently (harmless), two writes on the SAME goal may not — they
  // could resolve out of order and leave a stale card on screen.
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  // Only the newest load may write state: reloads after a mutation can overlap
  // and resolve out of order. The cleanup bumps the counter, which also covers
  // unmount.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++loadSeq.current;
    try {
      const goals = await getGoals(month);
      if (mine === loadSeq.current) setState({ status: "ready", goals });
    } catch (err) {
      if (mine === loadSeq.current) {
        setState({ status: "error", message: errorMessage(err) });
      }
    }
  }, [month]);

  useEffect(() => {
    setState({ status: "loading" });
    void load();
    return () => {
      loadSeq.current++;
    };
  }, [load]);

  // Orientation only ("how much can I even assign?"). Read-only and optional:
  // if it fails, the hint stays hidden instead of breaking the goals list.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const summary = await getMonthSummary(month);
        if (!cancelled) setSurplusCents(summary.saldo_cents);
      } catch {
        if (!cancelled) setSurplusCents(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [month]);

  async function runForGoal(id: number, action: () => Promise<unknown>) {
    if (busyIds.has(id)) return; // in-flight guard: one write per goal
    setActionError(null);
    setBusyIds((prev) => new Set(prev).add(id));
    try {
      await action();
      // Write endpoints return the raw row without the derived fields (they
      // depend on currentMonth) — so the list is reloaded, never patched.
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function handleCreate(values: GoalFormValues) {
    if (creating) return;
    setActionError(null);
    setCreating(true);
    try {
      await createGoal(values);
      setShowCreateForm(false);
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleEdit(id: number, values: GoalFormValues) {
    await runForGoal(id, async () => {
      await patchGoal(id, values);
      setEditingId(null);
    });
  }

  async function handleDelete(id: number) {
    await runForGoal(id, async () => {
      await deleteGoal(id);
      setConfirmDeleteId(null);
    });
  }

  async function handleAllocate(id: number, amountCents: number) {
    await runForGoal(id, () => putAllocation(id, month, amountCents));
  }

  const goals = state.status === "ready" ? state.goals : [];
  // An empty list is not a dead end: the form is the content.
  const formVisible = showCreateForm || (state.status === "ready" && goals.length === 0);

  return (
    <section>
      <div className="view-head">
        <h2>Sparziele</h2>
        {state.status === "ready" && goals.length > 0 && (
          <button
            type="button"
            className="link"
            aria-expanded={showCreateForm}
            onClick={() => setShowCreateForm((v) => !v)}
          >
            Neues Ziel
          </button>
        )}
      </div>

      {surplusCents !== null && (
        <p className="goal-context">
          Überschuss {monthLabel(month)}:{" "}
          <span className={`amount-value ${amountClass(surplusCents)}`}>
            <SignArrow cents={surplusCents} />
            {formatCents(surplusCents)}
          </span>{" "}
          — so viel steht diesen Monat zum Zuweisen bereit.
        </p>
      )}

      {state.status === "loading" && <p className="state">Lade Sparziele …</p>}

      {state.status === "error" && (
        <p className="state error">Fehler beim Laden: {state.message}</p>
      )}

      {state.status === "ready" && goals.length === 0 && (
        <p className="state">Noch kein Sparziel — leg dein erstes an.</p>
      )}

      {formVisible && (
        <GoalForm
          submitLabel="Ziel anlegen"
          busy={creating}
          onSubmit={(values) => void handleCreate(values)}
          onCancel={showCreateForm ? () => setShowCreateForm(false) : undefined}
        />
      )}

      {actionError && <p className="state error">Fehler: {actionError}</p>}

      {goals.map((goal) =>
        editingId === goal.id ? (
          <GoalForm
            key={goal.id}
            goal={goal}
            submitLabel="Änderungen speichern"
            busy={busyIds.has(goal.id)}
            onSubmit={(values) => void handleEdit(goal.id, values)}
            onCancel={() => setEditingId(null)}
          />
        ) : (
          <GoalCard
            key={goal.id}
            goal={goal}
            month={month}
            busy={busyIds.has(goal.id)}
            confirmingDelete={confirmDeleteId === goal.id}
            onEdit={() => {
              setActionError(null);
              setConfirmDeleteId(null);
              setEditingId(goal.id);
            }}
            onAskDelete={() => {
              setActionError(null);
              setConfirmDeleteId(goal.id);
            }}
            onCancelDelete={() => setConfirmDeleteId(null)}
            onDelete={() => void handleDelete(goal.id)}
            onAllocate={(cents) => void handleAllocate(goal.id, cents)}
          />
        ),
      )}
    </section>
  );
}

/* --- Create / edit form ---------------------------------------------------- */

/**
 * One form for both create and edit. Euro in, cents out — the conversion runs
 * exclusively through parseEuroToCents, prefilling through centsToInput, so the
 * round-trip cannot drift. The date input yields "YYYY-MM-DD" and is passed
 * through verbatim; empty means "no deadline" (null), which on PATCH clears it.
 */
function GoalForm({
  goal,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  goal?: Goal;
  submitLabel: string;
  busy: boolean;
  onSubmit: (values: GoalFormValues) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [amount, setAmount] = useState(
    goal === undefined ? "" : centsToInput(goal.target_cents),
  );
  const [date, setDate] = useState(goal?.target_date ?? "");
  const [error, setError] = useState<string | null>(null);
  const idPrefix = goal === undefined ? "new-goal" : `goal-${goal.id}`;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (trimmed === "") {
      setError("Name fehlt.");
      return;
    }
    const targetCents = parseEuroToCents(amount);
    if (targetCents === null) {
      setError("Zielbetrag nicht lesbar — z. B. „1.200“, „1200,50“ oder „1200.50“.");
      return;
    }
    if (targetCents <= 0) {
      setError("Zielbetrag muss größer als 0,00 € sein.");
      return;
    }
    setError(null);
    onSubmit({ name: trimmed, targetCents, targetDate: date === "" ? null : date });
  }

  return (
    <form className="inline-form" onSubmit={handleSubmit}>
      <div className="form-row">
        <div>
          <label htmlFor={`${idPrefix}-name`}>Name</label>
          <input
            id={`${idPrefix}-name`}
            type="text"
            autoFocus
            size={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="z. B. Notgroschen"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-amount`}>
            Zielbetrag <span className="hint">(Euro)</span>
          </label>
          <input
            id={`${idPrefix}-amount`}
            type="text"
            inputMode="decimal"
            size={12}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="1.200,00"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-date`}>
            Zieldatum <span className="hint">(optional)</span>
          </label>
          <input
            id={`${idPrefix}-date`}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Speichere …" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="link" onClick={onCancel} disabled={busy}>
            Abbrechen
          </button>
        )}
      </div>
      {error && <p className="state error">{error}</p>}
    </form>
  );
}

/* --- One goal -------------------------------------------------------------- */

function GoalCard({
  goal,
  month,
  busy,
  confirmingDelete,
  onEdit,
  onAskDelete,
  onCancelDelete,
  onDelete,
  onAllocate,
}: {
  goal: Goal;
  month: string;
  busy: boolean;
  confirmingDelete: boolean;
  onEdit: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
  onAllocate: (amountCents: number) => void;
}) {
  return (
    <article className="card goal">
      <div className="goal-head">
        <div>
          <span className="goal-name">{goal.name}</span>
          {/* Not red: red is reserved for amounts. Overdue is a state, not a sum. */}
          {goal.overdue && <span className="badge-pill goal-flag">überfällig</span>}
          <div className="goal-meta">
            Ziel: <span className="num">{formatCents(goal.target_cents)}</span>
            {goal.target_date === null
              ? " · kein Zieldatum"
              : ` · Zieldatum: ${monthLabelFromDate(goal.target_date)}`}
          </div>
        </div>
        <div className="goal-actions">
          {confirmingDelete ? (
            <>
              <span className="goal-confirm">
                Ziel samt allen Zuweisungen löschen?
              </span>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={onDelete}
              >
                {busy ? "Lösche …" : "Wirklich löschen?"}
              </button>
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={onCancelDelete}
              >
                Abbrechen
              </button>
            </>
          ) : (
            <>
              <button type="button" className="link" disabled={busy} onClick={onEdit}>
                Bearbeiten
              </button>
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={onAskDelete}
              >
                Löschen
              </button>
            </>
          )}
        </div>
      </div>

      <RequiredRate goal={goal} />
      <Progress goal={goal} />
      <WhatIf goal={goal} month={month} />
      <AllocationRow goal={goal} month={month} busy={busy} onAllocate={onAllocate} />
    </article>
  );
}

/**
 * The number the phase-3 gate is about: „Nötige Rate: 109,10 € / Monat für 11
 * Monate". Rendered verbatim from required_monthly_cents — never recomputed.
 */
function RequiredRate({ goal }: { goal: Goal }) {
  const rate = goal.required_monthly_cents;

  if (rate === null) {
    // Three documented causes, and they read very differently to a human. The
    // middle one is the "no open month left in the window" case: no rate can be
    // computed, so the honest number to show is what is still missing.
    if (goal.target_date === null) {
      return (
        <div className="goal-rate">
          <span className="goal-rate-label">Nötige Rate</span>
          <span className="goal-rate-value">—</span>
          <span className="goal-rate-sub">
            kein Zieldatum gesetzt — ohne Termin gibt es keine Rate
          </span>
        </div>
      );
    }
    if (goal.remaining_cents > 0) {
      return (
        <div className="goal-rate">
          <span className="goal-rate-label">Es fehlen noch</span>
          <span className="goal-rate-value">{formatCents(goal.remaining_cents)}</span>
          <span className="goal-rate-sub">
            kein offener Monat mehr bis {monthLabelFromDate(goal.target_date)} — keine
            Rate berechenbar
          </span>
        </div>
      );
    }
    return (
      <div className="goal-rate">
        <span className="goal-rate-label">Nötige Rate</span>
        <span className="goal-rate-value">—</span>
        <span className="goal-rate-sub">Ziel erreicht — nichts mehr nötig</span>
      </div>
    );
  }

  const months = goal.months_remaining ?? 0; // non-null whenever rate is non-null
  return (
    <div className="goal-rate">
      <span className="goal-rate-label">Nötige Rate</span>
      <span className="goal-rate-value">
        {formatCents(rate)} <span className="goal-rate-unit">/ Monat</span>
      </span>
      <span className="goal-rate-sub">
        {rate === 0
          ? "Ziel bereits erreicht — nichts mehr nötig"
          : `noch ${months} ${months === 1 ? "offener Monat" : "offene Monate"}${
              goal.target_date === null
                ? ""
                : ` bis ${monthLabelFromDate(goal.target_date)}`
            }`}
      </span>
    </div>
  );
}

function Progress({ goal }: { goal: Goal }) {
  // The bar clamps; the percentage does not — over-saving stays visible.
  const percent = Math.min(100, Math.max(0, goal.progress * 100));
  return (
    <div className="goal-progress">
      <span className="cat-bar">
        <span className="cat-bar-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="goal-progress-text">
        <span className="num">{formatCents(goal.saved_cents)}</span> von{" "}
        <span className="num">{formatCents(goal.target_cents)}</span> (
        {formatPercent(goal.progress)}) · noch{" "}
        <span className="num">{formatCents(goal.remaining_cents)}</span>
      </span>
    </div>
  );
}

/**
 * „Rate ändern → neues Zieldatum", computed locally on every keystroke with the
 * same formulas the server uses (docs/api.md), so no request is fired and the
 * number does not jump after the next reload.
 */
function WhatIf({ goal, month }: { goal: Goal; month: string }) {
  const [input, setInput] = useState("");
  // Derived from allocations[], not a server field: if this month is already
  // allocated, the projected payments start next month (inclusive window,
  // decision 2026-07-17).
  const currentMonthAllocated = goal.allocations.some((a) => a.month === month);

  function result(): string {
    if (input.trim() === "") {
      return "Rate eintragen, um den Zielmonat zu sehen.";
    }
    const monthly = parseEuroToCents(input);
    if (monthly === null) {
      return "Betrag nicht lesbar — z. B. „150“ oder „150,00“.";
    }
    if (monthly <= 0) {
      return "Mit 0,00 € pro Monat wird das Ziel nie erreicht.";
    }
    const needed = monthsNeeded(goal.target_cents, goal.saved_cents, monthly);
    if (needed === 0) return "Ziel ist bereits erreicht.";
    const reached = projectedTargetMonth(month, needed, currentMonthAllocated);
    if (needed === null || reached === null) {
      return "Mit dieser Rate wird das Ziel nie erreicht.";
    }
    return `Mit ${formatCents(monthly)} / Monat: Ziel erreicht im ${monthLabel(
      reached,
    )} (${needed} ${needed === 1 ? "Monat" : "Monate"}).`;
  }

  return (
    <div className="goal-row">
      <label htmlFor={`whatif-${goal.id}`}>
        Rate ändern <span className="hint">(Euro)</span>
      </label>
      <input
        id={`whatif-${goal.id}`}
        type="text"
        inputMode="decimal"
        size={10}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="150,00"
      />
      <span className="goal-row-result">{result()}</span>
    </div>
  );
}

function AllocationRow({
  goal,
  month,
  busy,
  onAllocate,
}: {
  goal: Goal;
  month: string;
  busy: boolean;
  onAllocate: (amountCents: number) => void;
}) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const thisMonth = goal.allocations.find((a) => a.month === month) ?? null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const amountCents = parseEuroToCents(input);
    if (amountCents === null) {
      setError("Betrag nicht lesbar — z. B. „100“ oder „100,50“.");
      return;
    }
    if (amountCents < 0) {
      setError("Negative Zuweisungen gibt es nicht.");
      return;
    }
    setError(null);
    setInput("");
    onAllocate(amountCents); // 0 deletes the allocation (docs/api.md)
  }

  return (
    <>
      <form className="goal-row" onSubmit={handleSubmit}>
        <label htmlFor={`alloc-${goal.id}`}>
          Diesen Monat zuweisen <span className="hint">({monthLabel(month)})</span>
        </label>
        <input
          id={`alloc-${goal.id}`}
          type="text"
          inputMode="decimal"
          size={10}
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          placeholder="0 = entfernen"
        />
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Speichere …" : "Zuweisen"}
        </button>
        <span className="goal-row-result">
          {thisMonth === null ? (
            <>Noch nichts zugewiesen. „0“ entfernt eine Zuweisung wieder.</>
          ) : (
            <>
              Aktuell zugewiesen:{" "}
              <span className="num">{formatCents(thisMonth.amount_cents)}</span> —
              Eingabe überschreibt, „0“ entfernt.
            </>
          )}
        </span>
      </form>
      {error && <p className="state error goal-row-error">{error}</p>}
      {goal.allocations.length > 0 && (
        <ul className="goal-allocations">
          {goal.allocations.map((a) => (
            <li key={a.id}>
              <span className="goal-alloc-month">{monthLabel(a.month)}</span>
              <span className="num">{formatCents(a.amount_cents)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
