import { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { MONTH_FILTER_SQL, MONTH_RE } from "../lib/months";
import { buildAgentContext } from "./context";
import {
  AgentAuthError,
  AgentTimeoutError,
  AgentUnavailableError,
  agentModel,
  runAgent,
  usingApiKey,
} from "./client";
import {
  buildGoalUserPrompt,
  buildMonthUserPrompt,
  GOAL_SYSTEM_PROMPT,
  MONTH_SYSTEM_PROMPT,
} from "./prompt";
import {
  GOAL_PLAN_SCHEMA,
  InvalidReportError,
  MONTH_REPORT_SCHEMA,
  parseGoalPlan,
  parseMonthReport,
} from "./schemas";

/**
 * Agent endpoints (phase 5). Read-only with respect to the finance tables:
 * this router writes to agent_reports (and, per call, agent_call_log) and
 * nothing else. Suggestions become buttons in the UI; anything the user
 * accepts is written through the existing goals endpoints, so no model output
 * ever reaches the finance data directly (decisions.md 2026-08-10).
 *
 * Reports are cached rather than regenerated on view: every generation costs
 * quota (subscription locally, real money on the public demo — phase 6), so
 * it takes an explicit click. On the public demo specifically, a daily cap
 * (agent_call_log, decisions.md 2026-08-11) bounds worst-case spend.
 *
 * `runner` is the seam for tests, mirroring how createApp takes the database:
 * the default runs the real subprocess/API call, tests inject a stub and
 * never spend anything.
 */

const ID_RE = /^\d+$/;

/**
 * Default cap on real calls per UTC day when running on a paid API key (the
 * public demo — decisions.md 2026-08-11). At Sonnet 5 pricing this bounds
 * worst-case daily spend to roughly a dollar. Never enforced on Noah's own
 * subscription usage — see `usingApiKey()`.
 */
const DEFAULT_AGENT_DAILY_LIMIT = 20;

/** Sargable string range on the ISO timestamp — no Date object, no timezone math. */
const CALLS_TODAY_SQL =
  "SELECT COUNT(*) AS n FROM agent_call_log WHERE created_at >= strftime('%Y-%m-%dT00:00:00Z', 'now')";

function agentDailyLimit(): number {
  const raw = process.env.AGENT_DAILY_LIMIT;
  const parsed = raw !== undefined ? Number(raw) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_AGENT_DAILY_LIMIT;
}

export interface AgentDeps {
  runner?: typeof runAgent;
}

interface ReportRow {
  id: number;
  kind: string;
  subject: string;
  context_month: string;
  body_json: string;
  model: string;
  cost_usd_micros: number;
  created_at: string;
  goal_name: string | null;
}

const REPORT_SELECT = `
  SELECT r.id, r.kind, r.subject, r.context_month, r.body_json, r.model,
         r.cost_usd_micros, r.created_at, g.name AS goal_name
    FROM agent_reports r
    LEFT JOIN goals g ON r.kind = 'goal' AND g.id = CAST(r.subject AS INTEGER)`;

/**
 * Orphan filter: a report whose goal was deleted stays in the table (there is
 * no FK — see docs/schema.md) but must never surface. Invisible, not wrong.
 */
const NOT_ORPHANED = "(r.kind = 'month' OR g.id IS NOT NULL)";

function toReport(row: ReportRow) {
  return {
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    context_month: row.context_month,
    model: row.model,
    cost_usd_micros: row.cost_usd_micros,
    created_at: row.created_at,
    goal_name: row.goal_name,
    body: JSON.parse(row.body_json),
  };
}

/** Map agent failures to honest status codes instead of a blanket 500. */
function statusFor(err: unknown): 502 | 503 | 504 | null {
  if (err instanceof AgentAuthError || err instanceof AgentUnavailableError) return 503;
  if (err instanceof AgentTimeoutError) return 504;
  if (err instanceof InvalidReportError) return 502;
  return null;
}

export function createAgentRoutes(db: Database, deps: AgentDeps = {}): Hono {
  const run = deps.runner ?? runAgent;
  const agent = new Hono();

  // --- GET /api/agent/context?month=YYYY-MM ---------------------------------
  // The privacy preview: exactly what would be sent, shown before anything is.
  // No model call, no cost.

  agent.get("/context", (c) => {
    const month = c.req.query("month");
    if (month === undefined || !MONTH_RE.test(month)) {
      return c.json({ error: "month ist erforderlich (Format YYYY-MM)" }, 400);
    }
    return c.json(buildAgentContext(db, month));
  });

  // --- GET /api/agent/reports?currentMonth=YYYY-MM --------------------------

  agent.get("/reports", (c) => {
    const currentMonth = c.req.query("currentMonth");
    if (currentMonth === undefined || !MONTH_RE.test(currentMonth)) {
      return c.json({ error: "currentMonth ist erforderlich (Format YYYY-MM)" }, 400);
    }
    const rows = db
      .prepare(
        `${REPORT_SELECT} WHERE r.context_month = ? AND ${NOT_ORPHANED} ORDER BY r.kind, r.id`
      )
      .all(currentMonth) as ReportRow[];
    return c.json(rows.map(toReport));
  });

  // --- GET /api/agent/reports/:id/context -----------------------------------
  // What was actually sent for this report. The audit half of the promise:
  // the preview shows the future, this shows the past.

  agent.get("/reports/:id/context", (c) => {
    const raw = c.req.param("id");
    if (!ID_RE.test(raw)) return c.json({ error: "Ungültige id" }, 400);
    const row = db
      .prepare("SELECT context_json FROM agent_reports WHERE id = ?")
      .get(Number(raw)) as { context_json: string } | undefined;
    if (!row) return c.json({ error: `Bericht ${raw} existiert nicht` }, 404);
    return c.json(JSON.parse(row.context_json));
  });

  // --- POST /api/agent/reports ----------------------------------------------
  // { kind: 'month', currentMonth } | { kind: 'goal', goalId, currentMonth }
  // `subject` is derived here, never taken from the client — a month report
  // whose subject disagreed with its context month would be silently wrong.

  agent.post("/reports", async (c) => {
    const body = await c.req.json().catch(() => null);
    const kind = body?.kind;
    const currentMonth = body?.currentMonth;

    if (kind !== "month" && kind !== "goal") {
      return c.json({ error: "kind muss 'month' oder 'goal' sein" }, 400);
    }
    if (typeof currentMonth !== "string" || !MONTH_RE.test(currentMonth)) {
      return c.json({ error: "currentMonth ist erforderlich (Format YYYY-MM)" }, 400);
    }

    let subject: string;
    let goalId = 0;
    if (kind === "month") {
      subject = currentMonth;
    } else {
      goalId = body?.goalId;
      if (!Number.isSafeInteger(goalId) || goalId <= 0) {
        return c.json({ error: "goalId ist erforderlich (ganze Zahl > 0)" }, 400);
      }
      const goal = db.prepare("SELECT id FROM goals WHERE id = ?").get(goalId);
      if (!goal) return c.json({ error: `Sparziel ${goalId} existiert nicht` }, 404);
      subject = String(goalId);
    }

    // An empty month produces an empty payload: quota spent on a report that
    // can only say "keine Daten". Refuse up front rather than after the call.
    const txCount = db
      .prepare(`SELECT COUNT(*) AS n FROM transactions t WHERE ${MONTH_FILTER_SQL}`)
      .get(currentMonth, currentMonth) as { n: number };
    if (txCount.n === 0) {
      return c.json({ error: `Für ${currentMonth} gibt es keine Buchungen zu analysieren` }, 400);
    }

    // Only real money is rate-limited. Regenerating an existing report is a
    // real call even though it doesn't add a row — see agent_call_log in
    // docs/schema.md for why the count comes from a separate table.
    if (usingApiKey()) {
      const limit = agentDailyLimit();
      const { n } = db.prepare(CALLS_TODAY_SQL).get() as { n: number };
      if (n >= limit) {
        return c.json(
          { error: `Tageslimit für Analysen erreicht (${limit}). Bitte morgen erneut versuchen.` },
          429
        );
      }
    }

    const context = buildAgentContext(db, currentMonth);

    try {
      const result =
        kind === "month"
          ? await run({
              systemPrompt: MONTH_SYSTEM_PROMPT,
              userPrompt: buildMonthUserPrompt(context),
              schema: MONTH_REPORT_SCHEMA as unknown as Record<string, unknown>,
            })
          : await run({
              systemPrompt: GOAL_SYSTEM_PROMPT,
              userPrompt: buildGoalUserPrompt(context, goalId),
              schema: GOAL_PLAN_SCHEMA as unknown as Record<string, unknown>,
            });

      // Validate before persisting: a schema is an instruction to the model,
      // not a guarantee from it.
      const parsed =
        kind === "month" ? parseMonthReport(result.output) : parseGoalPlan(result.output);

      // The log entry and the report it produced are one fact — either both
      // land or neither does.
      const persist = db.transaction(() => {
        db.prepare("INSERT INTO agent_call_log DEFAULT VALUES").run();
        db.prepare(
          `INSERT INTO agent_reports
             (kind, subject, context_month, body_json, context_json, model, cost_usd_micros)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(kind, subject, context_month) DO UPDATE SET
             body_json = excluded.body_json,
             context_json = excluded.context_json,
             model = excluded.model,
             cost_usd_micros = excluded.cost_usd_micros,
             created_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`
        ).run(
          kind,
          subject,
          currentMonth,
          JSON.stringify(parsed),
          JSON.stringify(context),
          result.model,
          result.costUsdMicros
        );
      });
      persist();

      const row = db
        .prepare(
          `${REPORT_SELECT} WHERE r.kind = ? AND r.subject = ? AND r.context_month = ?`
        )
        .get(kind, subject, currentMonth) as ReportRow;
      return c.json(toReport(row), 201);
    } catch (err) {
      const status = statusFor(err);
      if (status !== null) {
        return c.json({ error: (err as Error).message }, status);
      }
      throw err;
    }
  });

  // --- GET /api/agent/status ------------------------------------------------
  // Which model the UI should name, without making a call.

  agent.get("/status", (c) => c.json({ model: agentModel() }));

  return agent;
}
