import { beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createApp } from "../src/app";
import { createTestDb, fixture } from "./helpers";

let db: Database;
let app: Hono;

beforeEach(() => {
  db = createTestDb();
  app = createApp(db);
});

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function importFixture(name: string, presetId = "generic", accountId = "1") {
  const fd = new FormData();
  fd.append("file", new File([fixture(name)], name));
  fd.append("accountId", accountId);
  fd.append("presetId", presetId);
  return app.request("/api/import", { method: "POST", body: fd });
}

describe("GET /api/health", () => {
  it("returns ok", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("accounts", () => {
  it("lists the seeded Girokonto", async () => {
    const res = await app.request("/api/accounts");
    const accounts = (await res.json()) as Array<Record<string, unknown>>;
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ id: 1, name: "Girokonto", type: "giro", iban: null });
  });

  it("creates an account and validates type", async () => {
    const res = await app.request("/api/accounts", json({ name: "FNZ Depot", type: "depot" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ name: "FNZ Depot", type: "depot" });

    const bad = await app.request("/api/accounts", json({ name: "X", type: "kaffeekasse" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toHaveProperty("error");
  });
});

describe("categories", () => {
  it("returns seeded categories incl. kind", async () => {
    const res = await app.request("/api/categories");
    const categories = (await res.json()) as Array<{ name: string; kind: string }>;
    expect(categories).toHaveLength(9);
    expect(categories.find((c) => c.name === "Sparen/Depot")?.kind).toBe("transfer");
  });
});

describe("import", () => {
  it("lists presets", async () => {
    const res = await app.request("/api/import/presets");
    const presets = (await res.json()) as Array<{ id: string; label: string }>;
    expect(presets.map((p) => p.id)).toEqual(["sparkasse-camt", "ing", "generic"]);
    expect(presets[0]).toHaveProperty("label");
  });

  it("imports in-file duplicates as real bookings and is idempotent on re-import", async () => {
    // duplikate.csv = the same card payment twice on the same day
    const first = (await (await importFixture("duplikate.csv")).json()) as Record<string, unknown>;
    expect(first).toMatchObject({ imported: 2, duplicates: 0, autoCategorized: 0, uncategorized: 2 });

    const second = (await (await importFixture("duplikate.csv")).json()) as Record<string, unknown>;
    expect(second).toMatchObject({ imported: 0, duplicates: 2 });
  });

  it("rejects files without a matching header row with 400", async () => {
    const fd = new FormData();
    fd.append("file", new File([new TextEncoder().encode("foo;bar\n1;2\n")], "x.csv"));
    fd.append("accountId", "1");
    fd.append("presetId", "generic");
    const res = await app.request("/api/import", { method: "POST", body: fd });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Kopfzeile nicht gefunden – passt das gewählte Bank-Preset zur Datei?",
    });
  });

  it("rejects uploads over 10 MB with 413", async () => {
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(10 * 1024 * 1024 + 1024)], "riesig.csv"));
    fd.append("accountId", "1");
    fd.append("presetId", "generic");
    const res = await app.request("/api/import", { method: "POST", body: fd });
    expect(res.status).toBe(413);
    expect(await res.json()).toHaveProperty("error");
  });

  it("rejects unknown preset and missing account", async () => {
    const badPreset = await importFixture("duplikate.csv", "gibtsnicht");
    expect(badPreset.status).toBe(400);
    const badAccount = await importFixture("duplikate.csv", "generic", "999");
    expect(badAccount.status).toBe(400);
  });

  it("returns row errors for broken files", async () => {
    const res = await importFixture("kaputte-zeilen.csv");
    const body = (await res.json()) as { imported: number; errors: unknown[] };
    expect(body.imported).toBe(2);
    expect(body.errors).toHaveLength(3);
  });
});

describe("transactions", () => {
  it("lists transactions with category name, newest first", async () => {
    await importFixture("negative-betraege.csv");
    const res = await app.request("/api/transactions");
    const txs = (await res.json()) as Array<{ booking_date: string; category_name: string | null }>;
    expect(txs.map((t) => t.booking_date)).toEqual(["2026-04-03", "2026-04-02", "2026-04-01"]);
    expect(txs[0]?.category_name).toBeNull();
  });

  it("filters by month (string comparison), category and uncategorized", async () => {
    await importFixture("negative-betraege.csv"); // April 2026
    await importFixture("duplikate.csv"); // June 2026

    const april = (await (await app.request("/api/transactions?month=2026-04")).json()) as unknown[];
    expect(april).toHaveLength(3);
    const june = (await (await app.request("/api/transactions?month=2026-06")).json()) as unknown[];
    expect(june).toHaveLength(2);

    const badMonth = await app.request("/api/transactions?month=04.2026");
    expect(badMonth.status).toBe(400);

    const uncat = (await (await app.request("/api/transactions?uncategorized=true")).json()) as unknown[];
    expect(uncat).toHaveLength(5);
  });

  it("PATCH sets and clears the category manually", async () => {
    await importFixture("negative-betraege.csv");
    const [tx] = (await (await app.request("/api/transactions")).json()) as Array<{ id: number }>;
    const cat = db.prepare("SELECT id, name FROM categories WHERE name = 'Miete/Wohnen'").get() as {
      id: number;
      name: string;
    };

    const res = await app.request(`/api/transactions/${tx!.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ categoryId: cat.id }),
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as { category_id: number; category_name: string };
    expect(updated.category_id).toBe(cat.id);
    expect(updated.category_name).toBe("Miete/Wohnen");

    const cleared = await app.request(`/api/transactions/${tx!.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ categoryId: null }),
    });
    expect(((await cleared.json()) as { category_id: number | null }).category_id).toBeNull();

    const missing = await app.request("/api/transactions/99999", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ categoryId: cat.id }),
    });
    expect(missing.status).toBe(404);

    const badCat = await app.request(`/api/transactions/${tx!.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ categoryId: 99999 }),
    });
    expect(badCat.status).toBe(400);
  });
});

describe("rules", () => {
  it("creates a rule and immediately applies it to uncategorized transactions", async () => {
    await importFixture("negative-betraege.csv");
    const cat = db.prepare("SELECT id FROM categories WHERE name = 'Lebensmittel'").get() as {
      id: number;
    };

    const res = await app.request(
      "/api/rules",
      json({ field: "counterparty", pattern: "REWE", categoryId: cat.id })
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { rule: Record<string, unknown>; applied: number };
    expect(body.rule).toMatchObject({
      field: "counterparty",
      pattern: "REWE",
      category_id: cat.id,
      category_name: "Lebensmittel",
      priority: 0,
      active: 1,
    });
    expect(body.applied).toBe(1);

    const uncat = (await (await app.request("/api/transactions?uncategorized=true")).json()) as unknown[];
    expect(uncat).toHaveLength(2);

    const list = (await (await app.request("/api/rules")).json()) as unknown[];
    expect(list).toHaveLength(1);
  });

  it("validates rule input", async () => {
    const cat = db.prepare("SELECT id FROM categories LIMIT 1").get() as { id: number };
    expect((await app.request("/api/rules", json({ field: "nope", pattern: "x", categoryId: cat.id }))).status).toBe(400);
    expect((await app.request("/api/rules", json({ field: "both", pattern: "", categoryId: cat.id }))).status).toBe(400);
    expect((await app.request("/api/rules", json({ field: "both", pattern: "x", categoryId: 99999 }))).status).toBe(400);
  });

  it("rejects invalid /regex/ patterns with 400 but accepts valid ones", async () => {
    const cat = db.prepare("SELECT id FROM categories LIMIT 1").get() as { id: number };

    const bad = await app.request(
      "/api/rules",
      json({ field: "both", pattern: "/([invalid/", categoryId: cat.id })
    );
    expect(bad.status).toBe(400);
    expect(await bad.json()).toHaveProperty("error");
    expect(db.prepare("SELECT COUNT(*) AS n FROM rules").get()).toEqual({ n: 0 });

    const good = await app.request(
      "/api/rules",
      json({ field: "counterparty", pattern: "/^db (vertrieb|fernverkehr)/", categoryId: cat.id })
    );
    expect(good.status).toBe(201);
  });
});

describe("CORS", () => {
  it("allows the Vite dev origin", async () => {
    const res = await app.request("/api/health", {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
  });
});
