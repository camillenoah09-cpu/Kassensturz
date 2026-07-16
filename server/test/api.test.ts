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

  it("creates a credit account (type 'credit' since migration 003)", async () => {
    const res = await app.request("/api/accounts", json({ name: "Kreditkarte", type: "credit" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ name: "Kreditkarte", type: "credit", iban: null });
  });
});

describe("categories", () => {
  it("returns seeded categories incl. kind", async () => {
    const res = await app.request("/api/categories");
    const categories = (await res.json()) as Array<{ name: string; kind: string }>;
    expect(categories).toHaveLength(9);
    expect(categories.find((c) => c.name === "Sparen/Depot")?.kind).toBe("transfer");
  });

  it("POST creates a category in the GET shape and trims the name", async () => {
    const res = await app.request(
      "/api/categories",
      json({ name: "  Kreditkarte (Aufladung)  ", kind: "transfer" })
    );
    expect(res.status).toBe(201);
    const created = (await res.json()) as Record<string, unknown>;
    expect(created).toEqual({
      id: expect.any(Number),
      name: "Kreditkarte (Aufladung)",
      parent_id: null,
      kind: "transfer",
    });

    const list = (await (await app.request("/api/categories")).json()) as Array<{ name: string }>;
    expect(list).toHaveLength(10);
    expect(list.map((c) => c.name)).toContain("Kreditkarte (Aufladung)");
  });

  it("POST accepts an existing parentId and rejects unknown or non-integer ones", async () => {
    const parent = db.prepare("SELECT id FROM categories WHERE name = 'Freizeit'").get() as {
      id: number;
    };
    const ok = await app.request(
      "/api/categories",
      json({ name: "Kino", kind: "expense", parentId: parent.id })
    );
    expect(ok.status).toBe(201);
    expect(await ok.json()).toMatchObject({ name: "Kino", parent_id: parent.id, kind: "expense" });

    const unknown = await app.request(
      "/api/categories",
      json({ name: "X1", kind: "expense", parentId: 99999 })
    );
    expect(unknown.status).toBe(400);
    const nonInt = await app.request(
      "/api/categories",
      json({ name: "X2", kind: "expense", parentId: "7" })
    );
    expect(nonInt.status).toBe(400);
  });

  it("POST rejects empty name and invalid kind with 400", async () => {
    expect((await app.request("/api/categories", json({ name: "", kind: "expense" }))).status).toBe(400);
    expect((await app.request("/api/categories", json({ name: "   ", kind: "expense" }))).status).toBe(400);
    expect((await app.request("/api/categories", json({ kind: "expense" }))).status).toBe(400);
    expect((await app.request("/api/categories", json({ name: "X", kind: "spending" }))).status).toBe(400);
    expect((await app.request("/api/categories", json({ name: "X" }))).status).toBe(400);
    expect(db.prepare("SELECT COUNT(*) AS n FROM categories").get()).toEqual({ n: 9 });
  });

  it("POST returns 409 for duplicate names (also against the seed, after trim)", async () => {
    const first = await app.request("/api/categories", json({ name: "Urlaub", kind: "expense" }));
    expect(first.status).toBe(201);
    const dupe = await app.request("/api/categories", json({ name: "Urlaub", kind: "income" }));
    expect(dupe.status).toBe(409);
    expect(await dupe.json()).toEqual({ error: "Kategorie existiert bereits" });

    const seedDupe = await app.request("/api/categories", json({ name: "  Abos ", kind: "expense" }));
    expect(seedDupe.status).toBe(409);
    expect(await seedDupe.json()).toEqual({ error: "Kategorie existiert bereits" });
  });
});

describe("import", () => {
  it("lists presets", async () => {
    const res = await app.request("/api/import/presets");
    const presets = (await res.json()) as Array<{ id: string; label: string }>;
    expect(presets.map((p) => p.id)).toEqual(["sparkasse-camt", "ing", "vr-bank", "generic"]);
    expect(presets[0]).toHaveProperty("label");
  });

  it("imports a VR-Bank credit-card export idempotently (incl. empty purpose row)", async () => {
    const res = await app.request("/api/accounts", json({ name: "Kreditkarte", type: "credit" }));
    const account = (await res.json()) as { id: number };

    const first = (await (
      await importFixture("vr-bank.csv", "vr-bank", String(account.id))
    ).json()) as Record<string, unknown>;
    expect(first).toMatchObject({ imported: 4, duplicates: 0 });
    expect(first.errors).toEqual([]);

    const second = (await (
      await importFixture("vr-bank.csv", "vr-bank", String(account.id))
    ).json()) as Record<string, unknown>;
    expect(second).toMatchObject({ imported: 0, duplicates: 4 });

    const txs = (await (
      await app.request("/api/transactions?month=2026-07")
    ).json()) as Array<{ amount_cents: number; purpose: string | null }>;
    expect(txs).toHaveLength(4);
    expect(txs.map((t) => t.amount_cents).sort((a, b) => a - b)).toEqual([
      -104999, -2390, -350, 50000,
    ]);
  });

  it("rejects a partially matching preset with 400 and suggests the fitting one", async () => {
    // Sparkasse preset on a VR file: Buchungstag+Betrag match, counterparty doesn't
    const res = await importFixture("vr-bank.csv", "sparkasse-camt");
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("passt nur teilweise");
    expect(body.error).toContain("VR-Bank");
  });

  it("imports the UTF-16LE Excel copy identically (dedups against the semicolon original)", async () => {
    const res = await app.request("/api/accounts", json({ name: "Kreditkarte", type: "credit" }));
    const account = (await res.json()) as { id: number };

    const first = (await (
      await importFixture("vr-bank.csv", "vr-bank", String(account.id))
    ).json()) as Record<string, unknown>;
    expect(first).toMatchObject({ imported: 4, duplicates: 0 });

    // same statement copied out of Excel as "Unicode Text": UTF-16LE + BOM + tabs
    const second = (await (
      await importFixture("vr-bank-utf16.csv", "vr-bank", String(account.id))
    ).json()) as Record<string, unknown>;
    expect(second).toMatchObject({ imported: 0, duplicates: 4 });
    expect(second.errors).toEqual([]);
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

  it("PATCH re-categorizes an already categorized transaction and null returns it to the queue", async () => {
    await importFixture("negative-betraege.csv");
    const [tx] = (await (await app.request("/api/transactions")).json()) as Array<{ id: number }>;
    const catId = (name: string) =>
      (db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as { id: number }).id;
    const patch = (categoryId: number | null) =>
      app.request(`/api/transactions/${tx!.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ categoryId }),
      });

    // A -> B: switch a transaction that ALREADY has a category (not just null -> A)
    await patch(catId("Freizeit"));
    const res = await patch(catId("Lebensmittel"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      category_id: catId("Lebensmittel"),
      category_name: "Lebensmittel",
    });

    // B -> null: transaction shows up in the uncategorized queue again
    const uncatBefore = (await (
      await app.request("/api/transactions?uncategorized=true")
    ).json()) as Array<{ id: number }>;
    expect(uncatBefore.map((t) => t.id)).not.toContain(tx!.id);

    const cleared = await patch(null);
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as { category_id: number | null }).category_id).toBeNull();

    const uncatAfter = (await (
      await app.request("/api/transactions?uncategorized=true")
    ).json()) as Array<{ id: number }>;
    expect(uncatAfter.map((t) => t.id)).toContain(tx!.id);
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
