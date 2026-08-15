import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "../i18n/context";
import type { Lang, Messages } from "../i18n/messages";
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
import { amountClass } from "../lib/format";
import { currentMonth, shiftMonth } from "../lib/month";

/**
 * Agent view (phase 5). Two buttons and their results: analyse a month, plan a
 * savings goal. Generation is never automatic — every report costs quota, so it
 * takes a click (decisions.md 2026-08-10).
 *
 * The goal list comes from the agent context rather than GET /api/goals, so
 * this view shows exactly the numbers the agent is given. One request, and no
 * way for the two to drift apart.
 *
 * Language note (phase 7): the labels and chrome on this screen follow the
 * language switch, the REPORT BODIES do not. Those are model output, written in
 * German at generation time (agent/prompt.ts) and stored that way — translating
 * them here would mean re-generating or machine-translating a text whose numbers
 * were verified in German. Out of scope, and recorded in decisions.md.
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
 * bill — labelled as an estimate wherever it appears. Two decimals with the
 * language's own decimal mark; the currency is USD in both, because that is
 * what the model is billed in.
 */
function formatCost(micros: number, lang: Lang, m: Messages): string {
  const usd = (micros / 1_000_000).toFixed(2);
  return m.agent.cost(lang === "de" ? usd.replace(".", ",") : usd);
}

function reportMeta(report: AgentReport, lang: Lang, m: Messages): string {
  const stamp = report.created_at.slice(0, 16).replace("T", " ");
  return `${stamp} UTC · ${report.model} · ${formatCost(report.cost_usd_micros, lang, m)}`;
}

/** Small sign arrow, ≤14px, colored via currentColor from the parent's pos/neg class. */
function SignArrow({ cents }: { cents: number }) {
  if (cents > 0) return <ArrowUp size={14} strokeWidth={2} />;
  if (cents < 0) return <ArrowDown size={14} strokeWidth={2} />;
  return null;
}

export function AgentView() {
  const { m, fmt } = useI18n();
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
          message: err instanceof Error ? err.message : m.common.unknownError,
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
        setActionError(err instanceof Error ? err.message : m.common.unknownError);
      } finally {
        setBusy(null);
      }
    },
    [month, m]
  );

  return (
    <section>
      <div className="month-nav dash-nav">
        <button
          type="button"
          className="step"
          onClick={() => setMonth((prev) => shiftMonth(prev, -1))}
          aria-label={m.common.prevMonth}
        >
          <ChevronLeft size={16} strokeWidth={1.5} />
        </button>
        <span className="dash-period">{fmt.monthLabel(month)}</span>
        <button
          type="button"
          className="step"
          onClick={() => setMonth((prev) => shiftMonth(prev, 1))}
          aria-label={m.common.nextMonth}
        >
          <ChevronRight size={16} strokeWidth={1.5} />
        </button>
      </div>

      {state.status === "loading" && <p className="state">{m.agent.loading}</p>}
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
  const { m, fmt } = useI18n();
  return (
    <div className="card agent-notice">
      <p>
        {m.agent.payloadIntro} <strong>{m.agent.payloadNever}</strong>.
        {model !== null && <>{m.agent.payloadModel(model)}</>}
      </p>
      <p className="agent-notice-counts">
        {m.agent.payloadCounts({
          months: context.trend.length,
          categories: context.categories.length,
          counterparties: context.top_counterparties.length,
          recurring: context.recurring.length,
          goals: context.goals.length,
        })}
      </p>
      {context.unnamed_outflow.count > 0 && (
        <p className="agent-notice-counts">
          {m.agent.unnamedOutflow(
            context.unnamed_outflow.count,
            fmt.cents(context.unnamed_outflow.sum_cents),
          )}
        </p>
      )}
      <button type="button" className="link" onClick={onToggle}>
        {open ? m.agent.hidePayload : m.agent.showPayload}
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
  const { m, fmt, lang } = useI18n();
  return (
    <div className="card agent-block">
      <div className="agent-block-head">
        <h3>{m.agent.analysisOf(fmt.monthLabel(month))}</h3>
        <button
          type="button"
          className="btn-primary"
          onClick={onGenerate}
          disabled={disabled}
        >
          {busy
            ? m.agent.analysing
            : report === null
              ? m.agent.analyse
              : m.agent.regenerate}
        </button>
      </div>

      {report === null && !busy && (
        <p className="state">{m.agent.noReport}</p>
      )}

      {report !== null && (
        <div className="agent-report">
          <p className="agent-headline">{report.body.headline}</p>

          {report.body.findings.length > 0 && (
            <>
              <h4>{m.agent.findings}</h4>
              <ul className="agent-list">
                {report.body.findings.map((f, i) => (
                  <li key={i}>
                    <span className="agent-item-title">{f.title}</span>
                    {f.amount_cents !== null && (
                      <span
                        className={`agent-item-amount amount-value ${amountClass(f.amount_cents)}`}
                      >
                        <SignArrow cents={f.amount_cents} />
                        {fmt.cents(f.amount_cents)}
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
              <h4>{m.agent.watch}</h4>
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
              <h4>{m.agent.suggestions}</h4>
              <ul className="agent-list">
                {report.body.suggestions.map((s, i) => (
                  <li key={i}>
                    <span className="agent-item-title">{s.title}</span>
                    {s.monthly_cents !== null && (
                      <span className="agent-item-amount">
                        {fmt.cents(s.monthly_cents)}
                        {m.agent.perMonth}
                      </span>
                    )}
                    <span className="agent-item-detail">{s.detail}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="agent-meta">{reportMeta(report, lang, m)}</p>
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
  const { m, fmt, lang } = useI18n();

  if (context.goals.length === 0) {
    return (
      <div className="card agent-block">
        <div className="agent-block-head">
          <h3>{m.agent.plans}</h3>
        </div>
        <p className="state">{m.agent.noGoals}</p>
      </div>
    );
  }

  return (
    <div className="card agent-block">
      <div className="agent-block-head">
        <h3>{m.agent.plans}</h3>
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
                {isBusy
                  ? m.agent.calculating
                  : report === null
                    ? m.agent.createPlan
                    : m.agent.regenerate}
              </button>
            </div>

            <p className="agent-goal-facts">
              {m.agent.goalFacts(
                fmt.cents(goal.saved_cents),
                fmt.cents(goal.target_cents),
              )}
              {goal.required_monthly_cents !== null &&
                m.agent.goalNeeded(fmt.cents(goal.required_monthly_cents))}
              {goal.months_remaining !== null &&
                m.agent.goalMonthsLeft(goal.months_remaining)}
            </p>

            {report !== null && (
              <div className="agent-report">
                <p className="agent-headline">{report.body.headline}</p>
                <p className="agent-item-detail">{report.body.assessment}</p>

                <p className="agent-goal-verdict">
                  {report.body.feasible ? m.agent.feasible : m.agent.notFeasible}
                  {report.body.suggested_monthly_cents !== null && (
                    <>
                      {" "}
                      {m.agent.suggestedRate}{" "}
                      <strong>
                        {fmt.cents(report.body.suggested_monthly_cents)}
                        {m.agent.perMonth}
                      </strong>
                    </>
                  )}
                </p>

                {report.body.sources.length > 0 && (
                  <>
                    <h4>{m.agent.sources}</h4>
                    <ul className="agent-list">
                      {report.body.sources.map((s, i) => (
                        <li key={i}>
                          <span className="agent-item-title">
                            {fmt.category(s.category)}
                          </span>
                          <span className="agent-item-amount">
                            {fmt.cents(s.monthly_cents)}
                            {m.agent.perMonth}
                          </span>
                          <span className="agent-item-detail">{s.rationale}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {report.body.tips.length > 0 && (
                  <>
                    <h4>{m.agent.tips}</h4>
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
                    <h4>{m.agent.risks}</h4>
                    <ul className="agent-list">
                      {report.body.risks.map((r, i) => (
                        <li key={i}>
                          <span className="agent-item-detail">{r}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                <p className="agent-meta">{reportMeta(report, lang, m)}</p>
              </div>
            )}
          </div>
        );
      })}
      <p className="agent-meta">
        {m.agent.surplus(fmt.monthLabel(context.month))}{" "}
        <span className={`amount-value ${amountClass(context.totals.saldo_cents)}`}>
          <SignArrow cents={context.totals.saldo_cents} />
          {fmt.cents(context.totals.saldo_cents)}
        </span>{" "}
        {m.agent.savingsRate(fmt.savingsRate(context.totals.savings_rate))}
      </p>
    </div>
  );
}
