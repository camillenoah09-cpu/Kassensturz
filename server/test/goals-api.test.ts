import { beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createApp } from "../src/app";
import { createTestDb } from "./helpers";

let db: Database;
let app: Hono;

beforeEach(() => {
  db = createTestDb();
  app = createApp(db);
});

const jsonReq = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

interface GoalView {
  id: number;
  name: string;
  target_cents: number;
  target_date: string | null;
  saved_cents: number;
  remaining_cents: number;
  months_remaining: number | null;
  required_monthly_cents: number | null;
  overdue: boolean;
  progress: number;
  allocations: Array<{ id: number; month: string; amount_cents: number }>;
}

/** Create a goal, return its id. */
async function createGoal(body: unknown): Promise<number> {
  const res = await app.request("/api/goals", jsonReq("POST", body));
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

async function listGoals(currentMonth: string): Promise<GoalView[]> {
  const res = await app.request(`/api/goals?currentMonth=${currentMonth}`);
  expect(res.status).toBe(200);
  return (await res.json()) as GoalView[];
}

async function allocate(goalId: number, month: string, amountCents: number) {
  return app.request(`/api/goals/${goalId}/allocations/${month}`, jsonReq("PUT", { amountCents }));
}

describe("POST /api/goals", () => {
  it("creates a goal and returns the raw row (no computed fields without currentMonth)", async () => {
    const res = await app.request(
      "/api/goals",
      jsonReq("POST", { name: "  Notgroschen  ", targetCents: 120000, targetDate: "2027-06-30" })
    );
    expect(res.status).toBe(201);
    const goal = (await res.json()) as Record<string, unknown>;
    expect(goal).toMatchObject({
      id: 1,
      name: "Notgroschen", // trimmed
      target_cents: 120000,
      target_date: "2027-06-30",
    });
    expect(typeof goal.created_at).toBe("string");
    expect(goal).not.toHaveProperty("required_monthly_cents");
  });

  it("accepts a goal without a target date", async () => {
    const res = await app.request("/api/goals", jsonReq("POST", { name: "Laptop", targetCents: 1 }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ target_date: null });
  });

  it.each([
    ["empty name", { name: "   ", targetCents: 100 }],
    ["missing name", { targetCents: 100 }],
    ["targetCents 0", { name: "X", targetCents: 0 }],
    ["negative targetCents", { name: "X", targetCents: -100 }],
    ["float targetCents", { name: "X", targetCents: 100.5 }],
    ["string targetCents", { name: "X", targetCents: "100" }],
    ["missing targetCents", { name: "X" }],
    ["german date", { name: "X", targetCents: 100, targetDate: "30.06.2027" }],
    ["month only", { name: "X", targetCents: 100, targetDate: "2027-06" }],
    ["impossible day", { name: "X", targetCents: 100, targetDate: "2027-02-31" }],
    ["feb 29 in a non-leap year", { name: "X", targetCents: 100, targetDate: "2027-02-29" }],
    ["month 13", { name: "X", targetCents: 100, targetDate: "2027-13-01" }],
    ["number as date", { name: "X", targetCents: 100, targetDate: 20270630 }],
  ])("rejects %s with 400", async (_label, body) => {
    const res = await app.request("/api/goals", jsonReq("POST", body));
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: string }).toHaveProperty("error");
    expect(db.prepare("SELECT COUNT(*) AS n FROM goals").get()).toMatchObject({ n: 0 });
  });

  it("accepts Feb 29 in an actual leap year", async () => {
    const res = await app.request(
      "/api/goals",
      jsonReq("POST", { name: "X", targetCents: 100, targetDate: "2028-02-29" })
    );
    expect(res.status).toBe(201);
  });
});

describe("money stays an exact integer (iron rule 1)", () => {
  // Number.isInteger(1e20) is true -> better-sqlite3 would bind a double and
  // SQLite would store type 'real'. Every later SUM() would be float math.
  it.each([
    ["1e20", 1e20],
    ["MAX_SAFE_INTEGER + 1", Number.MAX_SAFE_INTEGER + 1],
    ["above the 10 bn EUR cap", 1_000_000_000_001],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("rejects targetCents %s with 400", async (_label, targetCents) => {
    const res = await app.request("/api/goals", jsonReq("POST", { name: "X", targetCents }));
    expect(res.status).toBe(400);
    expect(db.prepare("SELECT COUNT(*) AS n FROM goals").get()).toMatchObject({ n: 0 });
  });

  it("accepts the cap itself and stores it as an INTEGER, not a REAL", async () => {
    const res = await app.request(
      "/api/goals",
      jsonReq("POST", { name: "X", targetCents: 1_000_000_000_000 })
    );
    expect(res.status).toBe(201);
    expect(
      db.prepare("SELECT typeof(target_cents) AS t FROM goals WHERE id = 1").get()
    ).toMatchObject({ t: "integer" });
  });

  it.each([
    ["1e20", 1e20],
    ["MAX_SAFE_INTEGER + 1", Number.MAX_SAFE_INTEGER + 1],
    ["above the 10 bn EUR cap", 1_000_000_000_001],
  ])("rejects amountCents %s with 400", async (_label, amountCents) => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await app.request(
      `/api/goals/${id}/allocations/2026-07`,
      jsonReq("PUT", { amountCents })
    );
    expect(res.status).toBe(400);
    expect(db.prepare("SELECT COUNT(*) AS n FROM goal_allocations").get()).toMatchObject({ n: 0 });
  });

  it("stores a valid allocation as an INTEGER, not a REAL", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    expect((await allocate(id, "2026-07", 20000)).status).toBe(200);
    expect(
      db.prepare("SELECT typeof(amount_cents) AS t FROM goal_allocations").get()
    ).toMatchObject({ t: "integer" });
  });

  it("PATCH rejects an unsafe targetCents too", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await app.request(`/api/goals/${id}`, jsonReq("PATCH", { targetCents: 1e20 }));
    expect(res.status).toBe(400);
    expect(
      db.prepare("SELECT typeof(target_cents) AS t FROM goals WHERE id = ?").get(id)
    ).toMatchObject({ t: "integer" });
  });
});

describe("path parameters are strict", () => {
  // Number() happily accepts all of these and would silently hit goal 1
  it.each(["0x1", "1e0", "1.0", "%201%20", "+1", "1abc"])(
    "rejects id %s with 400 instead of resolving it to goal 1",
    async (rawId) => {
      await createGoal({ name: "Echt", targetCents: 120000 });
      const res = await app.request(`/api/goals/${rawId}`, jsonReq("PATCH", { name: "Gekapert" }));
      expect(res.status).toBe(400);
      // goal 1 is untouched
      expect(db.prepare("SELECT name FROM goals WHERE id = 1").get()).toMatchObject({
        name: "Echt",
      });
    }
  );

  it("rejects a non-numeric id on DELETE with 400", async () => {
    const res = await app.request("/api/goals/1.0", { method: "DELETE" });
    expect(res.status).toBe(400);
  });

  it("rejects a non-numeric id on the allocation upsert with 400", async () => {
    const res = await app.request("/api/goals/1e0/allocations/2026-07", jsonReq("PUT", { amountCents: 1 }));
    expect(res.status).toBe(400);
  });
});

describe("GET /api/goals — computed fields", () => {
  it("requires currentMonth", async () => {
    expect((await app.request("/api/goals")).status).toBe(400);
  });

  it.each(["2026-7", "2026-13", "2026", "Juli", "2026-00"])(
    "rejects currentMonth %s with 400",
    async (month) => {
      const res = await app.request(`/api/goals?currentMonth=${month}`);
      expect(res.status).toBe(400);
    }
  );

  // (a) THE GATE TEST — this exact number is what Noah checks by hand.
  it("(a) GATE: fresh goal 1.200 EUR, target 2027-06-30, now 2026-07 -> 100,00 EUR/month", async () => {
    // Window is INCLUSIVE of the current month and has no allocations yet:
    //   Jul, Aug, Sep, Oct, Nov, Dec, Jan, Feb, Mar, Apr, May, Jun = 12 months
    // required = ceil(120000 / 12) = 10000 cents = 100,00 EUR — matches Noah's
    // hand calculation. (The old exclusive window said 11 -> 10910 = 109,10 EUR.)
    await createGoal({ name: "Notgroschen", targetCents: 120000, targetDate: "2027-06-30" });
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      saved_cents: 0,
      remaining_cents: 120000,
      months_remaining: 12,
      required_monthly_cents: 10000,
      overdue: false,
      progress: 0,
      allocations: [],
    });
  });

  // (b) The hallmark of the correct model: allocating must not move the rate.
  it("(b) allocating the required rate for the current month keeps the rate stable", async () => {
    const id = await createGoal({ name: "Notgroschen", targetCents: 120000, targetDate: "2027-06-30" });
    // before: window 12, required 10000 (case a)
    await allocate(id, "2026-07", 10000);
    // after: saved = 10000, missing = 110000; July leaves the window -> 11 open
    // required = ceil(110000 / 11) = 10000 -> UNCHANGED. The rate may not jump
    // just because Noah did what the app told him to.
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      saved_cents: 10000,
      remaining_cents: 110000,
      months_remaining: 11,
      required_monthly_cents: 10000,
    });
  });

  // (c) The double-counting bug from the review: a future allocation inside
  // the window must count once (in saved), not twice.
  it("(c) future allocation inside the window: counted in saved, its month leaves the window", async () => {
    const id = await createGoal({ name: "Notgroschen", targetCents: 120000, targetDate: "2027-06-30" });
    await allocate(id, "2027-01", 60000); // future month, still inside Jul..Jun
    // saved = 60000, missing = 60000; window 12 - 1 (Jan is taken) = 11
    // required = ceil(60000 / 11) = ceil(5454.54) = 5455
    // cross-check that this actually reaches the goal:
    //   5455 * 11 + 60000 = 60005 + 60000 = 120005 >= 120000  ✓
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      saved_cents: 60000,
      remaining_cents: 60000,
      months_remaining: 11,
      required_monthly_cents: 5455,
    });
    expect(5455 * 11 + 60000).toBeGreaterThanOrEqual(120000);
    // and no 400: a future month is a perfectly valid allocation target
  });

  // (d) Outside the window: counts in saved, does not shrink the window.
  it("(d) allocation AFTER the target month counts in saved but keeps the window at 12", async () => {
    const id = await createGoal({ name: "Notgroschen", targetCents: 120000, targetDate: "2027-06-30" });
    await allocate(id, "2027-08", 5000); // after the target month (2027-06)
    // saved = 5000, missing = 115000; window stays Jul..Jun = 12 (Aug 2027 is
    // not in it) -> required = ceil(115000 / 12) = ceil(9583.33) = 9584
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      saved_cents: 5000,
      months_remaining: 12,
      required_monthly_cents: 9584,
    });
  });

  it("ignores a past allocation for the window but counts it in saved", async () => {
    const id = await createGoal({ name: "Notgroschen", targetCents: 120000, targetDate: "2027-06-30" });
    await allocate(id, "2026-06", 30000); // before the current month
    await allocate(id, "2026-07", 20000); // the current month -> leaves the window
    // saved = 50000, missing = 70000; window = 12 - 1 (only July is inside) = 11
    // required = ceil(70000 / 11) = ceil(6363.63) = 6364
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      saved_cents: 50000,
      remaining_cents: 70000,
      months_remaining: 11,
      required_monthly_cents: 6364,
      overdue: false,
    });
    // progress is a ratio, not money: 50000 / 120000
    expect(goal?.progress).toBeCloseTo(0.4166666, 6);
  });

  it("returns allocations sorted by month DESC", async () => {
    const id = await createGoal({ name: "X", targetCents: 100000 });
    await allocate(id, "2026-05", 100);
    await allocate(id, "2027-01", 300);
    await allocate(id, "2026-11", 200);
    const [goal] = await listGoals("2026-07");
    expect(goal?.allocations.map((a) => a.month)).toEqual(["2027-01", "2026-11", "2026-05"]);
  });

  it("reports a reached goal as required 0, remaining 0, progress 1", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000, targetDate: "2027-06-30" });
    await allocate(id, "2026-07", 120000);
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      saved_cents: 120000,
      remaining_cents: 0,
      required_monthly_cents: 0,
      overdue: false,
      progress: 1,
    });
  });

  it("clamps remaining at 0 when over-saved, but keeps progress > 1", async () => {
    const id = await createGoal({ name: "X", targetCents: 100000, targetDate: "2027-06-30" });
    await allocate(id, "2026-07", 150000);
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      saved_cents: 150000,
      remaining_cents: 0, // never negative
      required_monthly_cents: 0,
      progress: 1.5, // the overshoot stays visible
    });
  });

  it("marks a passed deadline as overdue with a null rate and an empty window", async () => {
    // target month 2026-04 lies before current month 2026-07 -> empty window.
    // months_remaining is a COUNT now, so it is 0, never negative.
    await createGoal({ name: "Zu spät", targetCents: 120000, targetDate: "2026-04-30" });
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      months_remaining: 0,
      required_monthly_cents: null, // no month left to spread over
      overdue: true,
      remaining_cents: 120000,
    });
  });

  it("is not overdue when a passed deadline was actually reached", async () => {
    const id = await createGoal({ name: "Geschafft", targetCents: 100000, targetDate: "2026-04-30" });
    await allocate(id, "2026-03", 100000);
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({ months_remaining: 0, overdue: false, remaining_cents: 0 });
  });

  it("target month == current month: the month is still open -> window 1, full amount due", async () => {
    // the current month counts: one month left to put the whole 120000 aside.
    // required = ceil(120000 / 1) = 120000. Not overdue — the month is running.
    await createGoal({ name: "Diesen Monat", targetCents: 120000, targetDate: "2026-07-31" });
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      months_remaining: 1,
      required_monthly_cents: 120000,
      overdue: false,
    });
  });

  it("target month == current month AND already allocated: window 0, rate null", async () => {
    // the only month in the window is taken -> nothing left to spread over,
    // even though 20000 is still missing. This is the months_remaining === 0
    // && remaining_cents > 0 case the UI renders as "Restbetrag" (api.md).
    const id = await createGoal({ name: "Knapp", targetCents: 120000, targetDate: "2026-07-31" });
    await allocate(id, "2026-07", 100000);
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      months_remaining: 0,
      required_monthly_cents: null,
      remaining_cents: 20000,
      overdue: false, // the deadline month has not passed yet
    });
  });

  it("target_date null -> months_remaining and required are null, never overdue", async () => {
    await createGoal({ name: "Irgendwann", targetCents: 120000 });
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({
      target_date: null,
      months_remaining: null,
      required_monthly_cents: null,
      overdue: false,
      remaining_cents: 120000,
    });
  });

  it("computes across the year boundary", async () => {
    // window Nov, Dec, Jan, Feb = 4 -> ceil(90000/4) = 22500
    await createGoal({ name: "Winter", targetCents: 90000, targetDate: "2027-02-15" });
    const [goal] = await listGoals("2026-11");
    expect(goal).toMatchObject({ months_remaining: 4, required_monthly_cents: 22500 });
  });

  it("returns an empty list when there are no goals", async () => {
    expect(await listGoals("2026-07")).toEqual([]);
  });
});

describe("PATCH /api/goals/:id", () => {
  it("updates a single field and leaves the others alone", async () => {
    const id = await createGoal({ name: "Alt", targetCents: 120000, targetDate: "2027-06-30" });
    const res = await app.request(`/api/goals/${id}`, jsonReq("PATCH", { name: "Neu" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      name: "Neu",
      target_cents: 120000,
      target_date: "2027-06-30",
    });
  });

  it("updates targetCents and recomputes the rate on the next GET", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000, targetDate: "2027-06-30" });
    await app.request(`/api/goals/${id}`, jsonReq("PATCH", { targetCents: 220000 }));
    // window Jul..Jun = 12 -> ceil(220000 / 12) = ceil(18333.33) = 18334
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({ target_cents: 220000, required_monthly_cents: 18334 });
  });

  it("clears the target date with an explicit null", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000, targetDate: "2027-06-30" });
    const res = await app.request(`/api/goals/${id}`, jsonReq("PATCH", { targetDate: null }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ target_date: null });
    const [goal] = await listGoals("2026-07");
    expect(goal).toMatchObject({ months_remaining: null, required_monthly_cents: null });
  });

  it("returns 404 for an unknown goal", async () => {
    const res = await app.request("/api/goals/999", jsonReq("PATCH", { name: "X" }));
    expect(res.status).toBe(404);
  });

  it.each([
    ["empty name", { name: "  " }],
    ["targetCents 0", { targetCents: 0 }],
    ["negative targetCents", { targetCents: -5 }],
    ["float targetCents", { targetCents: 1.5 }],
    ["invalid date", { targetDate: "2027-02-31" }],
    ["german date", { targetDate: "30.06.2027" }],
    ["no fields at all", {}],
    ["an array body", [1, 2]],
  ])("rejects %s with 400 and changes nothing", async (_label, body) => {
    const id = await createGoal({ name: "Original", targetCents: 120000, targetDate: "2027-06-30" });
    const res = await app.request(`/api/goals/${id}`, jsonReq("PATCH", body));
    expect(res.status).toBe(400);
    expect(db.prepare("SELECT name, target_cents, target_date FROM goals WHERE id = ?").get(id)).toEqual(
      { name: "Original", target_cents: 120000, target_date: "2027-06-30" }
    );
  });
});

describe("DELETE /api/goals/:id", () => {
  it("deletes the goal and cascades its allocations", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const other = await createGoal({ name: "Y", targetCents: 50000 });
    await allocate(id, "2026-06", 10000);
    await allocate(id, "2026-07", 20000);
    await allocate(other, "2026-07", 5000);

    const res = await app.request(`/api/goals/${id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });

    expect(db.prepare("SELECT COUNT(*) AS n FROM goal_allocations WHERE goal_id = ?").get(id)).toMatchObject({ n: 0 });
    // the other goal's allocation survives
    expect(db.prepare("SELECT COUNT(*) AS n FROM goal_allocations WHERE goal_id = ?").get(other)).toMatchObject({ n: 1 });
  });

  it("returns 404 for an unknown goal", async () => {
    const res = await app.request("/api/goals/999", { method: "DELETE" });
    expect(res.status).toBe(404);
  });
});

describe("PUT /api/goals/:id/allocations/:month", () => {
  it("creates an allocation in the Allocation shape documented in api.md", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await allocate(id, "2026-07", 20000);
    expect(res.status).toBe(200);
    // exactly the shape GET /api/goals nests under allocations[] — no goal_id,
    // that one is already in the path
    expect(await res.json()).toEqual({
      allocation: { id: 1, month: "2026-07", amount_cents: 20000 },
    });
  });

  it("upserts: a correction updates in place, it does not add a second row", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    await allocate(id, "2026-07", 20000);
    const res = await allocate(id, "2026-07", 35000);
    expect(res.status).toBe(200);

    const rows = db
      .prepare("SELECT month, amount_cents FROM goal_allocations WHERE goal_id = ?")
      .all(id);
    expect(rows).toEqual([{ month: "2026-07", amount_cents: 35000 }]);
    const [goal] = await listGoals("2026-07");
    expect(goal?.saved_cents).toBe(35000); // 35000, not 20000 + 35000
  });

  it("is idempotent: the same PUT twice yields the same state", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    await allocate(id, "2026-07", 20000);
    const before = db.prepare("SELECT * FROM goal_allocations WHERE goal_id = ?").all(id);
    await allocate(id, "2026-07", 20000);
    expect(db.prepare("SELECT * FROM goal_allocations WHERE goal_id = ?").all(id)).toEqual(before);
  });

  it("keeps allocations of different goals and months apart", async () => {
    const a = await createGoal({ name: "A", targetCents: 120000 });
    const b = await createGoal({ name: "B", targetCents: 120000 });
    await allocate(a, "2026-07", 100);
    await allocate(b, "2026-07", 200); // same month, other goal -> own row
    await allocate(a, "2026-08", 300); // same goal, other month -> own row
    expect(db.prepare("SELECT COUNT(*) AS n FROM goal_allocations").get()).toMatchObject({ n: 3 });
  });

  it("amountCents 0 deletes the allocation and returns allocation: null", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    await allocate(id, "2026-07", 20000);
    const res = await allocate(id, "2026-07", 0);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allocation: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM goal_allocations WHERE goal_id = ?").get(id)).toMatchObject({ n: 0 });
    const [goal] = await listGoals("2026-07");
    expect(goal?.saved_cents).toBe(0);
  });

  it("amountCents 0 on a non-existent allocation is a no-op, not an error", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await allocate(id, "2026-07", 0);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allocation: null });
  });

  it("rejects a negative amount with 400 and writes nothing", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await allocate(id, "2026-07", -1);
    expect(res.status).toBe(400);
    expect(db.prepare("SELECT COUNT(*) AS n FROM goal_allocations").get()).toMatchObject({ n: 0 });
  });

  it("rejects a negative amount even when overwriting an existing allocation", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    await allocate(id, "2026-07", 20000);
    expect((await allocate(id, "2026-07", -500)).status).toBe(400);
    expect(
      db.prepare("SELECT amount_cents FROM goal_allocations WHERE goal_id = ?").get(id)
    ).toMatchObject({ amount_cents: 20000 });
  });

  it.each([
    ["float", 100.5],
    ["string", "100"],
    ["null", null],
    ["undefined", undefined],
  ])("rejects a %s amountCents with 400", async (_label, amountCents) => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await app.request(
      `/api/goals/${id}/allocations/2026-07`,
      jsonReq("PUT", { amountCents })
    );
    expect(res.status).toBe(400);
  });

  it.each(["2026-7", "2026-13", "2026", "2026-00", "Juli"])(
    "rejects month %s with 400",
    async (month) => {
      const id = await createGoal({ name: "X", targetCents: 120000 });
      const res = await allocate(id, month, 100);
      expect(res.status).toBe(400);
    }
  );

  it("returns 404 for an unknown goal", async () => {
    const res = await allocate(999, "2026-07", 100);
    expect(res.status).toBe(404);
  });
});

describe("DELETE /api/goals/:id/allocations/:month", () => {
  it("removes the month's allocation", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    await allocate(id, "2026-07", 20000);
    await allocate(id, "2026-08", 30000);

    const res = await app.request(`/api/goals/${id}/allocations/2026-07`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });

    const [goal] = await listGoals("2026-08");
    expect(goal?.saved_cents).toBe(30000); // only August left
    expect(goal?.allocations).toHaveLength(1);
  });

  it("returns 404 when the month has no allocation", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await app.request(`/api/goals/${id}/allocations/2026-07`, { method: "DELETE" });
    expect(res.status).toBe(404);
  });

  it("returns 400 for a malformed month", async () => {
    const id = await createGoal({ name: "X", targetCents: 120000 });
    const res = await app.request(`/api/goals/${id}/allocations/2026-7`, { method: "DELETE" });
    expect(res.status).toBe(400);
  });
});

describe("schema constraints (defense in depth behind the API)", () => {
  it("UNIQUE(goal_id, month) rejects a second row for the same goal and month", () => {
    db.prepare("INSERT INTO goals (name, target_cents) VALUES ('X', 120000)").run();
    db.prepare("INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (1, '2026-07', 100)").run();
    expect(() =>
      db.prepare("INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (1, '2026-07', 200)").run()
    ).toThrow(/UNIQUE/i);
  });

  it("CHECK rejects target_cents <= 0", () => {
    expect(() =>
      db.prepare("INSERT INTO goals (name, target_cents) VALUES ('X', 0)").run()
    ).toThrow(/CHECK/i);
    expect(() =>
      db.prepare("INSERT INTO goals (name, target_cents) VALUES ('X', -1)").run()
    ).toThrow(/CHECK/i);
  });

  it("CHECK rejects a malformed month", () => {
    db.prepare("INSERT INTO goals (name, target_cents) VALUES ('X', 120000)").run();
    for (const bad of ["2026-7", "202607", "Juli 2026", "2026-07-01"]) {
      expect(() =>
        db.prepare("INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (1, ?, 100)").run(bad)
      ).toThrow(/CHECK/i);
    }
  });

  it("CHECK rejects an allocation of 0 or less (absence = no row)", () => {
    db.prepare("INSERT INTO goals (name, target_cents) VALUES ('X', 120000)").run();
    expect(() =>
      db.prepare("INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (1, '2026-07', 0)").run()
    ).toThrow(/CHECK/i);
    expect(() =>
      db.prepare("INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (1, '2026-07', -100)").run()
    ).toThrow(/CHECK/i);
  });

  it("FK rejects an allocation for a non-existent goal", () => {
    expect(() =>
      db.prepare("INSERT INTO goal_allocations (goal_id, month, amount_cents) VALUES (42, '2026-07', 100)").run()
    ).toThrow(/FOREIGN KEY/i);
  });
});
