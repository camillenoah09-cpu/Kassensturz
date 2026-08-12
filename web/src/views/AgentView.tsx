import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import {
  createAgentReport,
  getAgentContext,
  getAgentReports,
  getAgentStatus,
  type AgentContextPreview,
  type AgentReport,
  type GoalAgentReport,
  type MonthAgentReport,
} from "../lib/api";
import { amountClass, formatCents, formatSavingsRate } from "../lib/format";
import { currentMonth, monthLabel, shiftMonth } from "../lib/month";

/**
 * Agent view (phase 5). Two buttons and their results: analyse a month, plan a
 * savings goal. Generation is never automatic — every report costs quota, so it
 * takes a click (decisions.md 2026-08-10).
 *
 * The goal list comes from the agent context rather than GET /api/goals, so
 * this view shows exactly the numbers the agent is given. One request, and no
 * way for the two to drift apart.
 */

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; context: AgentContextPreview; reports: AgentReport[] };

/** Which generation is in flight — only one at a time, buttons disable. */
type Busy = { kind: "month" } | { kind: "goal"; goalId: number } | null;

function isMonthReport(r: AgentReport): r is MonthAgentReport {
  return r.kind === "month";
}

function isGoalReport(r: AgentReport): r is GoalAgentReport {
  return r.kind === "goal";
}

/**
 * Estimated equivalent cost. Runs on the subscription, so this is never a
 * bill — labelled as an estimate wherever it appears.
 */
function formatCost(micros: number): string {
  const usd = micros / 1_000_000;
  return `ca. ${usd.toFixed(2).replace(".", ",")} $`;
}

function reportMeta(report: AgentReport): string {
  const stamp = report.created_at.slice(0, 16).replace("T", " ");
  return `${stamp} UTC · ${report.model} · ${formatCost(report.cost_usd_micros)}`;
}

/** Small sign arrow, ≤14px, colored via currentColor from the parent's pos/neg class. */
function SignArrow({ cents }: { cents: number }) {
  if (cents > 0) return <ArrowUp size={14} strokeWidth={2} />;
  if (cents < 0) return <ArrowDown size={14} strokeWidth={2} />;
  return null;
}

export function AgentView() {
  const [month, setMonth] = useState<string>(currentMonth());
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [model, setModel] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showPayload, setShowPayload] = useState(false);

  // Overlapping month switches can resolve out of order — only the latest may
  // write state (same guard as App.tsx and GoalsView).
  const seq = useRef(0);

  const load = useCallback(async (target: string) => {
    const mine = ++seq.current;
    setState({ status: "loading" });
    try {
      const [context, reports] = await Promise.all([
        getAgentContext(target),
        getAgentReports(target),
      ]);
      if (mine === seq.current) setState({ status: "ready", context, reports });
    } catch (err) {
      if (mine === seq.current) {
        setState({
          status: "error",
          message: err instanceof Error ? err.message : "Unbekannter Fehler",
        });
      }
    }
  }, []);

  useEffect(() => {
    setActionError(null);
    void load(month);
  }, [month, load]);

  useEffect(() => {
    // Display only — a failure here must not block the view.
    getAgentStatus()
      .then((s) => setModel(s.model))
      .catch(() => setModel(null));
  }, []);

  const generate = useCallback(
    async (input: { kind: "month" } | { kind: "goal"; goalId: number }) => {
      setBusy(input.kind === "month" ? { kind: "month" } : { kind: "goal", goalId: input.goalId });
      setActionError(null);
      try {
        const report =
          input.kind === "month"
            ? await createAgentReport({ kind: "month", currentMonth: month })
            : await createAgentReport({
                kind: "goal",
                goalId: input.goalId,
                currentMonth: month,
              });
        setState((prev) => {
          if (prev.status !== "ready") return prev;
          // Replace the same (kind, subject) entry rather than appending — the
          // server upserts, so a regenerated report is the same row.
          const rest = prev.reports.filter(
            (r) => !(r.kind === report.kind && r.subject === report.subject)
          );
          return { ...prev, reports: [...rest, report] };
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Unbekannter Fehler");
      } finally {
        setBusy(null);
      }
    },
    [month]
  );

  return (
    <section>
      <div className="month-nav dash-nav">
        <button
          type="button"
          className="step"
          onClick={() => setMonth((m) => shiftMonth(m, -1))}
          aria-label="Vorheriger Monat"
        >
          <ChevronLeft size={16} strokeWidth={1.5} />
        </button>
        <span className="dash-period">{monthLabel(month)}</span>
        <button
          type="button"
          className="step"
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
          aria-label="Nächster Monat"
        >
          <ChevronRight size={16} strokeWidth={1.5} />
        </button>
      </div>

      {state.status === "loading" && <p className="state">Lade …</p>}
      {state.status === "error" && <p className="state error">{state.message}</p>}

      {state.status === "ready" && (
        <>
          <PayloadNotice
            context={state.context}
            model={model}
            open={showPayload}
            onToggle={() => setShowPayload((v) => !v)}
          />

          {actionError !== null && <p className="state error">{actionError}</p>}

          <MonthSection
            month={month}
            report={state.reports.find(isMonthReport) ?? null}
            busy={busy?.kind === "month"}
            disabled={busy !== null}
            onGenerate={() => void generate({ kind: "month" })}
          />

          <GoalSection
            context={state.context}
            reports={state.reports.filter(isGoalReport)}
            busy={busy}
            onGenerate={(goalId) => void generate({ kind: "goal", goalId })}
          />
        </>
      )}
    </section>
  );
}

// --- privacy notice ---------------------------------------------------------

function PayloadNotice({
  context,
  model,
  open,
  onToggle,
}: {
  context: AgentContextPreview;
  model: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="card agent-notice">
      <p>
        Gesendet werden Summen, Kategorien, Empfängernamen und Sparziel-Zahlen —{" "}
        <strong>keine Verwendungszwecke, IBANs oder Kontonamen</strong>.
        {model !== null && <> Modell: {model}, über dein Claude-Abo.</>}
      </p>
      <p className="agent-notice-counts">
        {context.trend.length} Monatssummen · {context.categories.length} Kategorien ·{" "}
        {context.top_counterparties.length} Empfänger ·{" "}
        {context.recurring.length} wiederkehrende Zahlungen · {context.goals.length} Sparziele
      </p>
      {context.unnamed_outflow.count > 0 && (
        <p className="agent-notice-counts">
          Dazu {context.unnamed_outflow.count} Buchungen ohne Empfängerfeld (
          {formatCents(context.unnamed_outflow.sum_cents)}) — die Bank liefert dort keinen Namen.
          Sie zählen in den Summen mit, aber der Agent kann sie nur über die Kategorie beurteilen.
        </p>
      )}
      <button type="button" className="link" onClick={onToggle}>
        {open ? "Nutzlast ausblenden" : "Genau ansehen, was gesendet wird"}
      </button>
      {open && <pre className="agent-payload">{JSON.stringify(context, null, 2)}</pre>}
    </div>
  );
}

// --- month analysis ---------------------------------------------------------

function MonthSection({
  month,
  report,
  busy,
  disabled,
  onGenerate,
}: {
  month: string;
  report: MonthAgentReport | null;
  busy: boolean;
  disabled: boolean;
  onGenerate: () => void;
}) {
  return (
    <div className="card agent-block">
      <div className="agent-block-head">
        <h3>Analyse {monthLabel(month)}</h3>
        <button
          type="button"
          className="btn-primary"
          onClick={onGenerate}
          disabled={disabled}
        >
          {busy ? "Analysiere …" : report === null ? "Analysieren" : "Neu erzeugen"}
        </button>
      </div>

      {report === null && !busy && (
        <p className="state">Noch keine Analyse für diesen Monat.</p>
      )}

      {report !== null && (
        <div className="agent-report">
          <p className="agent-headline">{report.body.headline}</p>

          {report.body.findings.length > 0 && (
            <>
              <h4>Beobachtungen</h4>
              <ul className="agent-list">
                {report.body.findings.map((f, i) => (
                  <li key={i}>
                    <span className="agent-item-title">{f.title}</span>
                    {f.amount_cents !== null && (
                      <span
                        className={`agent-item-amount amount-value ${amountClass(f.amount_cents)}`}
                      >
                        <SignArrow cents={f.amount_cents} />
                        {formatCents(f.amount_cents)}
                      </span>
                    )}
                    <span className="agent-item-detail">{f.detail}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {report.body.watch.length > 0 && (
            <>
              <h4>Im Auge behalten</h4>
              <ul className="agent-list">
                {report.body.watch.map((w, i) => (
                  <li key={i}>
                    <span className="agent-item-title">{w.title}</span>
                    <span className="agent-item-detail">{w.detail}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {report.body.suggestions.length > 0 && (
            <>
              <h4>Vorschläge</h4>
              <ul className="agent-list">
                {report.body.suggestions.map((s, i) => (
                  <li key={i}>
                    <span className="agent-item-title">{s.title}</span>
                    {s.monthly_cents !== null && (
                      <span className="agent-item-amount">
                        {formatCents(s.monthly_cents)}/Monat
                      </span>
                    )}
                    <span className="agent-item-detail">{s.detail}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="agent-meta">{reportMeta(report)}</p>
        </div>
      )}
    </div>
  );
}

// --- savings plans ----------------------------------------------------------

function GoalSection({
  context,
  reports,
  busy,
  onGenerate,
}: {
  context: AgentContextPreview;
  reports: GoalAgentReport[];
  busy: Busy;
  onGenerate: (goalId: number) => void;
}) {
  if (context.goals.length === 0) {
    return (
      <div className="card agent-block">
        <div className="agent-block-head">
          <h3>Sparpläne</h3>
        </div>
        <p className="state">
          Noch kein Sparziel angelegt — lege eines unter „Sparziele" an, dann kann der Agent
          einen Plan dafür rechnen.
        </p>
      </div>
    );
  }

  return (
    <div className="card agent-block">
      <div className="agent-block-head">
        <h3>Sparpläne</h3>
      </div>
      {context.goals.map((goal) => {
        const report = reports.find((r) => r.subject === String(goal.id)) ?? null;
        const isBusy = busy?.kind === "goal" && busy.goalId === goal.id;
        return (
          <div key={goal.id} className="agent-goal">
            <div className="agent-block-head">
              <h4 className="agent-goal-name">{goal.name}</h4>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onGenerate(goal.id)}
                disabled={busy !== null}
              >
                {isBusy ? "Rechne …" : report === null ? "Sparplan erstellen" : "Neu erzeugen"}
              </button>
            </div>

            <p className="agent-goal-facts">
              {formatCents(goal.saved_cents)} von {formatCents(goal.target_cents)}
              {goal.required_monthly_cents !== null && (
                <> · nötig {formatCents(goal.required_monthly_cents)}/Monat</>
              )}
              {goal.months_remaining !== null && (
                <> · noch {goal.months_remaining} offene Monate</>
              )}
            </p>

            {report !== null && (
              <div className="agent-report">
                <p className="agent-headline">{report.body.headline}</p>
                <p className="agent-item-detail">{report.body.assessment}</p>

                <p className="agent-goal-verdict">
                  {report.body.feasible ? "Machbar" : "So nicht machbar"}
                  {report.body.suggested_monthly_cents !== null && (
                    <>
                      {" "}
                      · empfohlene Rate{" "}
                      <strong>{formatCents(report.body.suggested_monthly_cents)}/Monat</strong>
                    </>
                  )}
                </p>

                {report.body.sources.length > 0 && (
                  <>
                    <h4>Woher das Geld kommen kann</h4>
                    <ul className="agent-list">
                      {report.body.sources.map((s, i) => (
                        <li key={i}>
                          <span className="agent-item-title">{s.category}</span>
                          <span className="agent-item-amount">
                            {formatCents(s.monthly_cents)}/Monat
                          </span>
                          <span className="agent-item-detail">{s.rationale}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {report.body.tips.length > 0 && (
                  <>
                    <h4>Hinweise</h4>
                    <ul className="agent-list">
                      {report.body.tips.map((t, i) => (
                        <li key={i}>
                          <span className="agent-item-title">{t.title}</span>
                          <span className="agent-item-detail">{t.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {report.body.risks.length > 0 && (
                  <>
                    <h4>Risiken</h4>
                    <ul className="agent-list">
                      {report.body.risks.map((r, i) => (
                        <li key={i}>
                          <span className="agent-item-detail">{r}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                <p className="agent-meta">{reportMeta(report)}</p>
              </div>
            )}
          </div>
        );
      })}
      <p className="agent-meta">
        Überschuss {monthLabel(context.month)}:{" "}
        <span className={`amount-value ${amountClass(context.totals.saldo_cents)}`}>
          <SignArrow cents={context.totals.saldo_cents} />
          {formatCents(context.totals.saldo_cents)}
        </span>{" "}
        · Sparquote {formatSavingsRate(context.totals.savings_rate)}
      </p>
    </div>
  );
}
