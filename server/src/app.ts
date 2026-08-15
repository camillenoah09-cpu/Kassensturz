import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { Database } from "better-sqlite3";
import { PRESETS, getPreset } from "./import/presets";
import { HeaderNotFoundError, PresetMismatchError, importCsv } from "./import/service";
import { applyRulesToUncategorized, isRegexPattern } from "./rules/engine";
import { MONTH_FILTER_SQL, MONTH_RE } from "./lib/months";
import { createSummaryRoutes } from "./summary";
import { createGoalRoutes } from "./goals";
import { createAgentRoutes } from "./agent/routes";

const UI_LANGS = new Set(["de", "en"]);

/**
 * Which language the UI opens in when the visitor has no stored choice.
 *
 * Set to "en" only in the public portfolio deploy (docs/deploy.md) so recruiters
 * land on English without having to find the toggle; Noah's Mac never sets the
 * variable and therefore keeps opening in German. Read per request rather than
 * cached at import time — that keeps it testable and costs nothing.
 * An unrecognised value falls back to German instead of failing the request.
 */
function resolveDefaultLang(): string {
  const raw = process.env.KASSENSTURZ_DEFAULT_LANG?.trim().toLowerCase();
  return raw !== undefined && UI_LANGS.has(raw) ? raw : "de";
}

const ACCOUNT_TYPES = new Set(["giro", "depot", "cash", "credit"]);
const CATEGORY_KINDS = new Set(["income", "expense", "transfer"]);
const RULE_FIELDS = new Set(["counterparty", "purpose", "both"]);
const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB, documented in docs/api.md

const TX_SELECT = `
  SELECT t.id, t.account_id, t.booking_date, t.value_date, t.amount_cents,
         t.currency, t.counterparty, t.purpose, t.category_id,
         c.name AS category_name, t.source_file, t.created_at
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id`;

/** Build the HTTP app around an already-migrated database. */
export function createApp(db: Database): Hono {
  const app = new Hono();

  app.use("/api/*", cors({ origin: "http://localhost:5173" }));

  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: err instanceof Error ? err.message : "Internal error" }, 500);
  });
  app.notFound((c) => c.json({ error: "Not found" }, 404));

  app.get("/api/health", (c) => c.json({ ok: true }));

  // Display defaults for the frontend — no data, no DB access. Its only consumer
  // is the language bootstrap in web/src/main.tsx (phase 7).
  app.get("/api/config", (c) => c.json({ defaultLang: resolveDefaultLang() }));

  // --- summary (Phase 2 aggregation, see src/summary.ts) ----------------------

  app.route("/api/summary", createSummaryRoutes(db));

  // --- goals (Phase 3 savings goals, see src/goals.ts) -----------------------

  app.route("/api/goals", createGoalRoutes(db));

  // --- agent (Phase 5 AI analysis, see src/agent/) ---------------------------

  app.route("/api/agent", createAgentRoutes(db));

  // --- accounts -------------------------------------------------------------

  app.get("/api/accounts", (c) => {
    const accounts = db.prepare("SELECT id, name, type, iban FROM accounts ORDER BY id").all();
    return c.json(accounts);
  });

  app.post("/api/accounts", async (c) => {
    const body = await c.req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const type = body?.type;
    const iban = typeof body?.iban === "string" && body.iban.trim() !== "" ? body.iban.trim() : null;
    if (name === "") return c.json({ error: "name ist erforderlich" }, 400);
    if (!ACCOUNT_TYPES.has(type)) {
      return c.json({ error: "type muss 'giro', 'depot', 'cash' oder 'credit' sein" }, 400);
    }
    const info = db
      .prepare("INSERT INTO accounts (name, type, iban) VALUES (?, ?, ?)")
      .run(name, type, iban);
    const account = db
      .prepare("SELECT id, name, type, iban FROM accounts WHERE id = ?")
      .get(info.lastInsertRowid);
    return c.json(account, 201);
  });

  // --- categories -----------------------------------------------------------

  app.get("/api/categories", (c) => {
    const categories = db
      .prepare("SELECT id, name, parent_id, kind FROM categories ORDER BY kind, name")
      .all();
    return c.json(categories);
  });

  app.post("/api/categories", async (c) => {
    const body = await c.req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const kind = body?.kind;
    const parentId = body?.parentId ?? null;
    if (name === "") return c.json({ error: "name ist erforderlich" }, 400);
    if (!CATEGORY_KINDS.has(kind)) {
      return c.json({ error: "kind muss 'income', 'expense' oder 'transfer' sein" }, 400);
    }
    if (parentId !== null) {
      if (!Number.isInteger(parentId)) {
        return c.json({ error: "parentId muss eine Zahl oder null sein" }, 400);
      }
      const parent = db.prepare("SELECT id FROM categories WHERE id = ?").get(parentId);
      if (!parent) return c.json({ error: `Kategorie ${parentId} existiert nicht` }, 400);
    }
    // categories.name is UNIQUE; better-sqlite3 is a single synchronous
    // connection, so the pre-check cannot race with the INSERT
    const existing = db.prepare("SELECT id FROM categories WHERE name = ?").get(name);
    if (existing) return c.json({ error: "Kategorie existiert bereits" }, 409);
    const info = db
      .prepare("INSERT INTO categories (name, kind, parent_id) VALUES (?, ?, ?)")
      .run(name, kind, parentId);
    const category = db
      .prepare("SELECT id, name, parent_id, kind FROM categories WHERE id = ?")
      .get(info.lastInsertRowid);
    return c.json(category, 201);
  });

  // --- import ---------------------------------------------------------------

  app.get("/api/import/presets", (c) =>
    c.json(PRESETS.map((p) => ({ id: p.id, label: p.label })))
  );

  app.post(
    "/api/import",
    bodyLimit({
      maxSize: MAX_IMPORT_BYTES,
      onError: (c) => c.json({ error: "Datei zu groß (max. 10 MB)" }, 413),
    }),
    async (c) => {
      const body = await c.req.parseBody();
      const file = body["file"];
      if (!(file instanceof File)) {
        return c.json({ error: "file (multipart) ist erforderlich" }, 400);
      }
      const accountId = Number(body["accountId"]);
      if (!Number.isInteger(accountId)) {
        return c.json({ error: "accountId ist erforderlich" }, 400);
      }
      const account = db.prepare("SELECT id FROM accounts WHERE id = ?").get(accountId);
      if (!account) return c.json({ error: `Konto ${accountId} existiert nicht` }, 400);
      const presetId = String(body["presetId"] ?? "");
      const preset = getPreset(presetId);
      if (!preset) return c.json({ error: `Unbekanntes Preset "${presetId}"` }, 400);

      const buffer = new Uint8Array(await file.arrayBuffer());
      try {
        const summary = importCsv(db, { buffer, preset, accountId, sourceFile: file.name });
        return c.json(summary);
      } catch (err) {
        // wrong preset / unknown format -> client error, not a silent empty
        // import (PresetMismatchError = header found but only partially matching)
        if (err instanceof HeaderNotFoundError || err instanceof PresetMismatchError) {
          return c.json({ error: err.message }, 400);
        }
        throw err;
      }
    }
  );

  // --- transactions ---------------------------------------------------------

  app.get("/api/transactions", (c) => {
    const month = c.req.query("month");
    const categoryId = c.req.query("categoryId");
    const uncategorized = c.req.query("uncategorized") === "true";

    const where: string[] = [];
    const params: (string | number)[] = [];
    if (month !== undefined && month !== "") {
      if (!MONTH_RE.test(month)) {
        return c.json({ error: "month muss das Format YYYY-MM haben" }, 400);
      }
      // month filter = plain string comparison, no date math (see lib/months.ts)
      where.push(MONTH_FILTER_SQL);
      params.push(month, month);
    }
    if (uncategorized) {
      where.push("t.category_id IS NULL");
    } else if (categoryId !== undefined && categoryId !== "") {
      const id = Number(categoryId);
      if (!Number.isInteger(id)) return c.json({ error: "categoryId muss eine Zahl sein" }, 400);
      where.push("t.category_id = ?");
      params.push(id);
    }
    const sql =
      TX_SELECT +
      (where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "") +
      " ORDER BY t.booking_date DESC, t.id DESC";
    return c.json(db.prepare(sql).all(...params));
  });

  app.patch("/api/transactions/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "Ungültige id" }, 400);
    const tx = db.prepare("SELECT id FROM transactions WHERE id = ?").get(id);
    if (!tx) return c.json({ error: `Transaktion ${id} existiert nicht` }, 404);

    const body = await c.req.json().catch(() => null);
    if (body === null || !("categoryId" in body)) {
      return c.json({ error: "categoryId ist erforderlich (Zahl oder null)" }, 400);
    }
    const categoryId = body.categoryId;
    if (categoryId !== null) {
      if (!Number.isInteger(categoryId)) {
        return c.json({ error: "categoryId muss eine Zahl oder null sein" }, 400);
      }
      const cat = db.prepare("SELECT id FROM categories WHERE id = ?").get(categoryId);
      if (!cat) return c.json({ error: `Kategorie ${categoryId} existiert nicht` }, 400);
    }
    db.prepare("UPDATE transactions SET category_id = ? WHERE id = ?").run(categoryId, id);
    const updated = db.prepare(`${TX_SELECT} WHERE t.id = ?`).get(id);
    return c.json(updated);
  });

  // --- rules ----------------------------------------------------------------

  app.get("/api/rules", (c) => {
    const rules = db
      .prepare(
        `SELECT r.id, r.priority, r.field, r.pattern, r.category_id,
                c.name AS category_name, r.active
           FROM rules r
           JOIN categories c ON c.id = r.category_id
          ORDER BY r.priority DESC, r.id`
      )
      .all();
    return c.json(rules);
  });

  app.post("/api/rules", async (c) => {
    const body = await c.req.json().catch(() => null);
    const field = body?.field;
    const pattern = typeof body?.pattern === "string" ? body.pattern.trim() : "";
    const categoryId = body?.categoryId;
    const priority = body?.priority ?? 0;
    if (!RULE_FIELDS.has(field)) {
      return c.json({ error: "field muss 'counterparty', 'purpose' oder 'both' sein" }, 400);
    }
    if (pattern === "") return c.json({ error: "pattern ist erforderlich" }, 400);
    if (!Number.isInteger(categoryId)) return c.json({ error: "categoryId ist erforderlich" }, 400);
    if (!Number.isInteger(priority)) return c.json({ error: "priority muss eine Zahl sein" }, 400);
    // validate "/…/" patterns up front (the engine additionally skips invalid
    // regexes at match time as defense in depth)
    if (isRegexPattern(pattern)) {
      try {
        new RegExp(pattern.slice(1, -1), "i");
      } catch {
        return c.json({ error: `Ungültige Regex in pattern: ${pattern}` }, 400);
      }
    }
    const cat = db.prepare("SELECT id FROM categories WHERE id = ?").get(categoryId);
    if (!cat) return c.json({ error: `Kategorie ${categoryId} existiert nicht` }, 400);

    // rule INSERT + immediate application run atomically: either the rule
    // exists AND was applied, or neither happened
    const createRule = db.transaction(() => {
      const info = db
        .prepare("INSERT INTO rules (priority, field, pattern, category_id) VALUES (?, ?, ?, ?)")
        .run(priority, field, pattern, categoryId);
      const applied = applyRulesToUncategorized(db);
      return { ruleId: info.lastInsertRowid, applied };
    });
    const { ruleId, applied } = createRule();
    const rule = db
      .prepare(
        `SELECT r.id, r.priority, r.field, r.pattern, r.category_id,
                c.name AS category_name, r.active
           FROM rules r JOIN categories c ON c.id = r.category_id
          WHERE r.id = ?`
      )
      .get(ruleId);
    return c.json({ rule, applied }, 201);
  });

  return app;
}
