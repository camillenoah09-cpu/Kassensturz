import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createAgentRoutes } from "../src/agent/routes";
import { AgentAuthError, AgentTimeoutError, AgentUnavailableError } from "../src/agent/client";
import type { AgentRunResult } from "../src/agent/client";
import { createTestDb } from "./helpers";

/**
 * The runner is stubbed throughout: these tests must never spawn a subprocess
 * or spend quota. `createAgentRoutes(db, { runner })` is the seam for exactly
 * that, mirroring how createApp takes the database.
 *
 * The point of the failure cases is that every one of them has an HONEST
 * status code. An expired login answering 500 would send Noah reading logs
 * instead of running `claude /login`.
 */

const VALID_MONTH_OUTPUT = {
  headline: "Juli war ein solider Monat.",
  findings: [
    { title: "Miete dominiert", detail: "Größter Einzelposten.", amount_cents: -80000, category: "Miete/Wohnen" },
  ],
  watch: [{ title: "Spotify teurer", detail: "Von 9,99 auf 11,99 €." }],
  suggestions: [{ title: "Abos prüfen", detail: "Zwei laufende Verträge.", monthly_cents: 2498 }],
};

const VALID_GOAL_OUTPUT = {
  headline: "Das Ziel ist machbar.",
  assessment: "Die nötige Rate liegt unter dem Überschuss.",
  feasible: true,
  suggested_monthly_cents: 10000,
  sources: [{ category: "Freizeit", monthly_cents: 5000, rationale: "Hier ist Luft." }],
  tips: [{ title: "Dauerauftrag", detail: "Am Monatsanfang abbuchen lassen." }],
  risks: ["Ein größerer Einmalkauf kippt den Monat."],
};

let db: Database;

function makeApp(runner: (params: unknown) => Promise<AgentRunResult>) {
  const app = new Hono();
  app.route("/api/agent", createAgentRoutes(db, { runner: runner as never }));
  return app;
}

function okRunner(output: unknown) {
  return vi.fn(async (): Promise<AgentRunResult> => ({
    output,
    model: "claude-sonnet-5",
    costUsdMicros: 41_000,
  }));
}

function seedGoal(): number {
  const info = db
    .prepare("INSERT INTO goals (name, target_cents, target_date) VALUES (?, ?, ?)")
    .run("Notgroschen", 120000, "2027-06-30");
  return Number(info.lastInsertRowid);
}

beforeEach(() => {
  db = createTestDb();
  const catId = (db.prepare("SELECT id FROM categories WHERE name = 'Miete/Wohnen'").get() as {
    id: number;
  }).id;
  db.prepare(
    `INSERT INTO transactions
       (account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash)
     VALUES (1, '2026-07-02', -80000, 'Vermieter', 'Miete Juli', ?, 'h1')`
  ).run(catId);
});

describe("GET /api/agent/context", () => {
  it("rejects a missing or malformed month", async () => {
    const app = makeApp(okRunner(VALID_MONTH_OUTPUT));
    expect((await app.request("/api/agent/context")).status).toBe(400);
    expect((await app.request("/api/agent/context?month=2026-13")).status).toBe(400);
    expect((await app.request("/api/agent/context?month=Juli")).status).toBe(400);
  });

  it("returns the payload without calling the model", async () => {
    const runner = okRunner(VALID_MONTH_OUTPUT);
    const res = await makeApp(runner).request("/api/agent/context?month=2026-07");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { month: string; totals: { expense_cents: number } };
    expect(body.month).toBe("2026-07");
    expect(body.totals.expense_cents).toBe(-80000);
    // the preview must be free — that is the point of showing it first
    expect(runner).not.toHaveBeenCalled();
  });
});

describe("POST /api/agent/reports — validation", () => {
  it("rejects an unknown kind and a malformed month", async () => {
    const app = makeApp(okRunner(VALID_MONTH_OUTPUT));
    const bad = async (body: unknown) =>
      (
        await app.request("/api/agent/reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      ).status;
    expect(await bad({ kind: "wetter", currentMonth: "2026-07" })).toBe(400);
    expect(await bad({ kind: "month", currentMonth: "2026-13" })).toBe(400);
    expect(await bad({ kind: "month" })).toBe(400);
  });

  it("404s on a goal that does not exist", async () => {
    const res = await makeApp(okRunner(VALID_GOAL_OUTPUT)).request("/api/agent/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "goal", goalId: 999, currentMonth: "2026-07" }),
    });
    expect(res.status).toBe(404);
  });

  it("refuses a month with no bookings instead of spending quota on it", async () => {
    const runner = okRunner(VALID_MONTH_OUTPUT);
    const res = await makeApp(runner).request("/api/agent/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "month", currentMonth: "2026-03" }),
    });
    expect(res.status).toBe(400);
    expect(runner).not.toHaveBeenCalled();
  });
});

describe("POST /api/agent/reports — success and caching", () => {
  it("stores the report and serves it back without a second call", async () => {
    const runner = okRunner(VALID_MONTH_OUTPUT);
    const app = makeApp(runner);
    const created = await app.request("/api/agent/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "month", currentMonth: "2026-07" }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { kind: string; body: { headline: string }; model: string };
    expect(body.kind).toBe("month");
    expect(body.body.headline).toBe(VALID_MONTH_OUTPUT.headline);
    expect(body.model).toBe("claude-sonnet-5");

    const listed = await app.request("/api/agent/reports?currentMonth=2026-07");
    const reports = (await listed.json()) as unknown[];
    expect(reports).toHaveLength(1);
    // reading a cached report costs nothing
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("upserts on regeneration rather than piling up rows", async () => {
    const app = makeApp(okRunner(VALID_MONTH_OUTPUT));
    const post = () =>
      app.request("/api/agent/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "month", currentMonth: "2026-07" }),
      });
    await post();
    await post();
    const rows = db.prepare("SELECT COUNT(*) AS n FROM agent_reports").get() as { n: number };
    expect(rows.n).toBe(1);
  });

  it("keeps the same goal in two months apart", async () => {
    // context_month is part of the key: an August plan must not overwrite July.
    const goalId = seedGoal();
    const catId = (db.prepare("SELECT id FROM categories WHERE name = 'Freizeit'").get() as {
      id: number;
    }).id;
    db.prepare(
      `INSERT INTO transactions
         (account_id, booking_date, amount_cents, counterparty, purpose, category_id, import_hash)
       VALUES (1, '2026-08-05', -2000, 'Kino', 'Ticket', ?, 'h2')`
    ).run(catId);

    const app = makeApp(okRunner(VALID_GOAL_OUTPUT));
    for (const month of ["2026-07", "2026-08"]) {
      await app.request("/api/agent/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "goal", goalId, currentMonth: month }),
      });
    }
    const rows = db.prepare("SELECT COUNT(*) AS n FROM agent_reports").get() as { n: number };
    expect(rows.n).toBe(2);
  });

  it("records exactly what was sent, and serves it for auditing", async () => {
    const app = makeApp(okRunner(VALID_MONTH_OUTPUT));
    const created = await app.request("/api/agent/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "month", currentMonth: "2026-07" }),
    });
    const { id } = (await created.json()) as { id: number };
    const res = await app.request(`/api/agent/reports/${id}/context`);
    expect(res.status).toBe(200);
    const sent = (await res.json()) as { month: string; privacy_note: string };
    expect(sent.month).toBe("2026-07");
    // the stored payload is subject to the same promise as the live one
    expect(JSON.stringify(sent)).not.toContain("Miete Juli");
  });
});

describe("GET /api/agent/reports — orphan filtering", () => {
  it("hides a plan whose goal was deleted", async () => {
    const goalId = seedGoal();
    const app = makeApp(okRunner(VALID_GOAL_OUTPUT));
    await app.request("/api/agent/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "goal", goalId, currentMonth: "2026-07" }),
    });
    expect(((await (await app.request("/api/agent/reports?currentMonth=2026-07")).json()) as unknown[])).toHaveLength(1);

    db.prepare("DELETE FROM goals WHERE id = ?").run(goalId);

    // The row survives (no FK, by design) but must never surface again.
    const after = (await (await app.request("/api/agent/reports?currentMonth=2026-07")).json()) as unknown[];
    expect(after).toHaveLength(0);
    const stillThere = db.prepare("SELECT COUNT(*) AS n FROM agent_reports").get() as { n: number };
    expect(stillThere.n).toBe(1);
  });
});

describe("POST /api/agent/reports — failure modes get honest status codes", () => {
  const post = (app: Hono) =>
    app.request("/api/agent/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "month", currentMonth: "2026-07" }),
    });

  it("503 with an actionable hint when the login expired", async () => {
    const app = makeApp(vi.fn(async () => Promise.reject(new AgentAuthError())) as never);
    const res = await post(app);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    // the message must tell Noah what to DO, not what broke
    expect(body.error).toContain("claude");
    expect(body.error).toContain("anmelden");
  });

  it("503 when the agent is unreachable", async () => {
    const app = makeApp(
      vi.fn(async () => Promise.reject(new AgentUnavailableError("SDK fehlt"))) as never
    );
    expect((await post(app)).status).toBe(503);
  });

  it("504 on timeout", async () => {
    const app = makeApp(vi.fn(async () => Promise.reject(new AgentTimeoutError())) as never);
    expect((await post(app)).status).toBe(504);
  });

  it("502 when the model answers off-contract, and stores nothing", async () => {
    // A schema is an instruction to the model, not a guarantee from it.
    const app = makeApp(okRunner({ headline: "ok", findings: "nicht mal eine Liste" }));
    const res = await post(app);
    expect(res.status).toBe(502);
    const rows = db.prepare("SELECT COUNT(*) AS n FROM agent_reports").get() as { n: number };
    expect(rows.n).toBe(0);
  });

  it("502 rather than persisting an unsafe integer as a cent value", async () => {
    // 1e20 would be bound as a double and SQLite would store the column as
    // 'real' — quietly turning later arithmetic into float math.
    const app = makeApp(
      okRunner({
        ...VALID_MONTH_OUTPUT,
        suggestions: [{ title: "x", detail: "y", monthly_cents: 1e20 }],
      })
    );
    expect((await post(app)).status).toBe(502);
    const rows = db.prepare("SELECT COUNT(*) AS n FROM agent_reports").get() as { n: number };
    expect(rows.n).toBe(0);
  });
});

describe("POST /api/agent/reports — daily call cap (phase 6, real-money mode only)", () => {
  // usingApiKey() and agentDailyLimit() read process.env live on every call —
  // no module needs re-importing, just the env var needs to be set before the
  // request and restored after, so these tests never leak into others.
  const ORIGINAL_KEY = process.env.ANTHROPIC_API_KEY;
  const ORIGINAL_LIMIT = process.env.AGENT_DAILY_LIMIT;

  afterEach(() => {
    if (ORIGINAL_KEY === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = ORIGINAL_KEY;
    if (ORIGINAL_LIMIT === undefined) delete process.env.AGENT_DAILY_LIMIT;
    else process.env.AGENT_DAILY_LIMIT = ORIGINAL_LIMIT;
  });

  const post = (app: Hono) =>
    app.request("/api/agent/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "month", currentMonth: "2026-07" }),
    });

  it("blocks the call once the cap is reached, BEFORE spending a call on it", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test-only";
    process.env.AGENT_DAILY_LIMIT = "2";
    const runner = okRunner(VALID_MONTH_OUTPUT);
    const app = makeApp(runner);

    // Two regenerations of the SAME report — the case the log exists for:
    // upsert means neither adds a second agent_reports row, but both are
    // real calls and must both count.
    expect((await post(app)).status).toBe(201);
    expect((await post(app)).status).toBe(201);
    const blocked = await post(app);
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { error: string };
    expect(body.error).toContain("Tageslimit");

    // the block happens before the model is ever called — no wasted spend
    expect(runner).toHaveBeenCalledTimes(2);
    const log = db.prepare("SELECT COUNT(*) AS n FROM agent_call_log").get() as { n: number };
    expect(log.n).toBe(2);
  });

  it("never limits Noah's own subscription usage — no API key, no cap", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    process.env.AGENT_DAILY_LIMIT = "1"; // would block on the 2nd call in API-key mode
    const runner = okRunner(VALID_MONTH_OUTPUT);
    const app = makeApp(runner);

    expect((await post(app)).status).toBe(201);
    expect((await post(app)).status).toBe(201);
    expect((await post(app)).status).toBe(201);
    expect(runner).toHaveBeenCalledTimes(3);
  });

  it("logs exactly one call per generation, atomically with the report", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test-only";
    const app = makeApp(okRunner(VALID_MONTH_OUTPUT));
    await post(app);
    const log = db.prepare("SELECT COUNT(*) AS n FROM agent_call_log").get() as { n: number };
    expect(log.n).toBe(1);
  });

  it("logs nothing when the model call itself fails", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test-only";
    const app = makeApp(vi.fn(async () => Promise.reject(new AgentUnavailableError("kaputt"))) as never);
    await post(app);
    const log = db.prepare("SELECT COUNT(*) AS n FROM agent_call_log").get() as { n: number };
    expect(log.n).toBe(0);
  });
});
