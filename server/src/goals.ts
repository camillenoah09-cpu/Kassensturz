import { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { isValidIsoDate } from "./lib/dates";
import { MONTH_RE } from "./lib/months";
import { monthsBetween, requiredMonthlyCents } from "./lib/goals-math";

/**
 * Savings-goal endpoints (phase 3). Prepared statements only, money as
 * integer cents, months as "YYYY-MM" strings.
 *
 * All derived values (months_remaining, required_monthly_cents, progress, …)
 * come from lib/goals-math.ts — the single source of truth. `currentMonth` is
 * a mandatory query param rather than a server clock: the server has no
 * timezone-safe "today" (decisions.md 2026-07-16).
 */

interface GoalRow {
  id: number;
  name: string;
  target_cents: number;
  target_date: string | null;
  created_at: string;
}

interface AllocationRow {
  id: number;
  goal_id: number;
  month: string;
  amount_cents: number;
}

const GOAL_SELECT = "SELECT id, name, target_cents, target_date, created_at FROM goals";

/** Validate a target_date input: ISO YYYY-MM-DD that exists in the calendar, or null. */
function parseTargetDate(value: unknown): { targetDate: string | null; err: string | null } {
  if (value === null || value === undefined) return { targetDate: null, err: null };
  if (typeof value !== "string" || !isValidIsoDate(value)) {
    return { targetDate: null, err: "targetDate muss ein Datum im Format YYYY-MM-DD (oder null) sein" };
  }
  return { targetDate: value, err: null };
}

/** Validate a target_cents input: integer > 0 (mirrors the CHECK in migration 004). */
function parseTargetCents(value: unknown): { targetCents: number; err: string | null } {
  if (!Number.isInteger(value) || (value as number) <= 0) {
    return { targetCents: 0, err: "targetCents muss eine ganze Zahl > 0 sein (Cent)" };
  }
  return { targetCents: value as number, err: null };
}

export function createGoalRoutes(db: Database): Hono {
  const goals = new Hono();

  // --- read -----------------------------------------------------------------

  goals.get("/", (c) => {
    const currentMonth = c.req.query("currentMonth");
    if (currentMonth === undefined || !MONTH_RE.test(currentMonth)) {
      return c.json({ error: "currentMonth ist erforderlich (Format YYYY-MM)" }, 400);
    }

    const goalRows = db.prepare(`${GOAL_SELECT} ORDER BY id`).all() as GoalRow[];
    const allocationRows = db
      .prepare(
        "SELECT id, goal_id, month, amount_cents FROM goal_allocations ORDER BY goal_id, month DESC"
      )
      .all() as AllocationRow[];

    // group once instead of a query per goal (N+1)
    const byGoal = new Map<number, AllocationRow[]>();
    for (const row of allocationRows) {
      const list = byGoal.get(row.goal_id);
      if (list) list.push(row);
      else byGoal.set(row.goal_id, [row]);
    }

    const result = goalRows.map((goal) => {
      const allocations = byGoal.get(goal.id) ?? [];
      const savedCents = allocations.reduce((sum, a) => sum + a.amount_cents, 0);
      // remaining is what is still MISSING: clamped at 0, so over-saving does
      // not produce a negative "remaining". The overshoot stays visible via
      // saved_cents and progress > 1 (docs/api.md).
      const remainingCents = Math.max(0, goal.target_cents - savedCents);

      // month granularity: the server only knows YYYY-MM, never a day
      const targetMonth = goal.target_date === null ? null : goal.target_date.slice(0, 7);
      const monthsRemaining =
        targetMonth === null ? null : monthsBetween(currentMonth, targetMonth);
      const requiredMonthly =
        monthsRemaining === null
          ? null
          : requiredMonthlyCents(goal.target_cents, savedCents, monthsRemaining);

      return {
        id: goal.id,
        name: goal.name,
        target_cents: goal.target_cents,
        target_date: goal.target_date,
        created_at: goal.created_at,
        saved_cents: savedCents,
        remaining_cents: remainingCents,
        months_remaining: monthsRemaining,
        required_monthly_cents: requiredMonthly,
        // overdue: the target month lies strictly BEFORE the current one and
        // something is still missing. Target month == current month is not
        // overdue — the month is still running (decisions.md 2026-07-16).
        overdue: monthsRemaining !== null && monthsRemaining < 0 && remainingCents > 0,
        // ratio, not money — division is the last step (like savings_rate).
        // target_cents > 0 is a CHECK, so this never divides by zero.
        progress: savedCents / goal.target_cents,
        allocations: allocations.map((a) => ({
          id: a.id,
          month: a.month,
          amount_cents: a.amount_cents,
        })),
      };
    });

    return c.json(result);
  });

  // --- create / update / delete --------------------------------------------

  goals.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (name === "") return c.json({ error: "name ist erforderlich" }, 400);

    const { targetCents, err: centsErr } = parseTargetCents(body?.targetCents);
    if (centsErr) return c.json({ error: centsErr }, 400);
    const { targetDate, err: dateErr } = parseTargetDate(body?.targetDate);
    if (dateErr) return c.json({ error: dateErr }, 400);

    const info = db
      .prepare("INSERT INTO goals (name, target_cents, target_date) VALUES (?, ?, ?)")
      .run(name, targetCents, targetDate);
    const goal = db.prepare(`${GOAL_SELECT} WHERE id = ?`).get(info.lastInsertRowid);
    return c.json(goal, 201);
  });

  goals.patch("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "Ungültige id" }, 400);
    const existing = db.prepare("SELECT id FROM goals WHERE id = ?").get(id);
    if (!existing) return c.json({ error: `Ziel ${id} existiert nicht` }, 404);

    const body = await c.req.json().catch(() => null);
    if (body === null || typeof body !== "object") {
      return c.json({ error: "Body muss ein JSON-Objekt sein" }, 400);
    }

    // partial update: only the keys actually present are touched. targetDate is
    // explicitly nullable, so "key present with value null" (clear the date)
    // must be distinguishable from "key absent" (leave it alone).
    const sets: string[] = [];
    const params: (string | number | null)[] = [];

    if ("name" in body) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name === "") return c.json({ error: "name darf nicht leer sein" }, 400);
      sets.push("name = ?");
      params.push(name);
    }
    if ("targetCents" in body) {
      const { targetCents, err } = parseTargetCents(body.targetCents);
      if (err) return c.json({ error: err }, 400);
      sets.push("target_cents = ?");
      params.push(targetCents);
    }
    if ("targetDate" in body) {
      const { targetDate, err } = parseTargetDate(body.targetDate);
      if (err) return c.json({ error: err }, 400);
      sets.push("target_date = ?");
      params.push(targetDate);
    }
    if (sets.length === 0) {
      return c.json({ error: "Mindestens ein Feld (name, targetCents, targetDate) ist nötig" }, 400);
    }

    params.push(id);
    // column names come from the literals above, never from user input
    db.prepare(`UPDATE goals SET ${sets.join(", ")} WHERE id = ?`).run(...params);
    return c.json(db.prepare(`${GOAL_SELECT} WHERE id = ?`).get(id));
  });

  goals.delete("/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "Ungültige id" }, 400);
    // allocations go with it via ON DELETE CASCADE (foreign_keys is ON for
    // every connection, see src/db.ts)
    const info = db.prepare("DELETE FROM goals WHERE id = ?").run(id);
    if (info.changes === 0) return c.json({ error: `Ziel ${id} existiert nicht` }, 404);
    return c.json({ deleted: true });
  });

  // --- allocations ----------------------------------------------------------

  goals.put("/:id/allocations/:month", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "Ungültige id" }, 400);
    const month = c.req.param("month");
    if (!MONTH_RE.test(month)) {
      return c.json({ error: "month muss das Format YYYY-MM haben" }, 400);
    }
    const goal = db.prepare("SELECT id FROM goals WHERE id = ?").get(id);
    if (!goal) return c.json({ error: `Ziel ${id} existiert nicht` }, 404);

    const body = await c.req.json().catch(() => null);
    const amountCents = body?.amountCents;
    if (!Number.isInteger(amountCents)) {
      return c.json({ error: "amountCents muss eine ganze Zahl sein (Cent)" }, 400);
    }
    if (amountCents < 0) {
      return c.json({ error: "amountCents darf nicht negativ sein" }, 400);
    }
    // 0 = absence of an allocation, and absence has exactly one representation:
    // no row (decisions.md 2026-07-16)
    if (amountCents === 0) {
      db.prepare("DELETE FROM goal_allocations WHERE goal_id = ? AND month = ?").run(id, month);
      return c.json({ allocation: null });
    }

    // upsert on the UNIQUE(goal_id, month) index: a correction is an update,
    // never a second row -> the PUT is idempotent
    db.prepare(
      `INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (?, ?, ?)
         ON CONFLICT(goal_id, month) DO UPDATE SET amount_cents = excluded.amount_cents`
    ).run(id, month, amountCents);
    const allocation = db
      .prepare(
        "SELECT id, goal_id, month, amount_cents FROM goal_allocations WHERE goal_id = ? AND month = ?"
      )
      .get(id, month);
    return c.json({ allocation });
  });

  goals.delete("/:id/allocations/:month", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "Ungültige id" }, 400);
    const month = c.req.param("month");
    if (!MONTH_RE.test(month)) {
      return c.json({ error: "month muss das Format YYYY-MM haben" }, 400);
    }
    const info = db
      .prepare("DELETE FROM goal_allocations WHERE goal_id = ? AND month = ?")
      .run(id, month);
    if (info.changes === 0) {
      return c.json({ error: `Keine Zuweisung für Ziel ${id} im Monat ${month}` }, 404);
    }
    return c.json({ deleted: true });
  });

  return goals;
}
