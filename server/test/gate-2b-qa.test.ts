/**
 * QA Gate 2b — Noahs kompletter Flow, Ende-zu-Ende über die HTTP-App
 * gegen eine in-memory-DB (PLAN.md Phase 2b, Gate-Kriterien).
 *
 * Szenario: Kreditkarten-Konto anlegen → eigene transfer-Kategorie anlegen →
 * bestehende „Sparen/Depot"-Umbuchung umkategorisieren → VR-Bank-Export
 * importieren (idempotent, Dedup pro Konto) → Dashboard-Summen: die
 * Giro→KK-Umbuchung bleibt neutral, KK-Ausgaben erscheinen nach
 * Kategorisierung als Ausgaben im Gesamtbild.
 *
 * ACHTUNG: der "Gate-2b-Flow"-Block ist ABSICHTLICH sequenziell (eine DB über
 * alle Steps, wie Noahs echte Session). Die Steps bauen aufeinander auf —
 * schlägt ein früher Step fehl, folgen Folgefehler. Die kaputten Eingaben
 * (Step g) laufen separat mit frischer DB pro Test.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createApp } from "../src/app";
import { createTestDb, fixture } from "./helpers";

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

interface Tx {
  id: number;
  account_id: number;
  amount_cents: number;
  counterparty: string | null;
  purpose: string | null;
  category_name: string | null;
}

describe("Gate 2b — Noahs kompletter Flow (sequenziell, eine DB)", () => {
  let db: Database;
  let app: Hono;
  let creditAccountId: number;
  let transferCatId: number; // "Kreditkarte (Aufladung)"
  let giroTxId: number; // die bestehende Giro→KK-Umbuchung

  beforeAll(() => {
    db = createTestDb();
    app = createApp(db);
  });

  async function importFile(bytes: Uint8Array, name: string, presetId: string, accountId: number) {
    const fd = new FormData();
    fd.append("file", new File([bytes], name));
    fd.append("accountId", String(accountId));
    fd.append("presetId", presetId);
    const res = await app.request("/api/import", { method: "POST", body: fd });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  async function get(path: string) {
    const res = await app.request(path);
    return { status: res.status, body: (await res.json()) as any };
  }

  async function patchCategory(txId: number, categoryId: number | null) {
    const res = await app.request(`/api/transactions/${txId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ categoryId }),
    });
    return { status: res.status, body: (await res.json()) as any };
  }

  function seedCategoryId(name: string): number {
    const row = db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as
      | { id: number }
      | undefined;
    if (!row) throw new Error(`Kategorie fehlt: ${name}`);
    return row.id;
  }

  it("a) legt das Kreditkarten-Konto an (type 'credit' → 201)", async () => {
    const res = await app.request(
      "/api/accounts",
      json({ name: "Kreditkarte VR-Bank", type: "credit" })
    );
    expect(res.status).toBe(201);
    const account = (await res.json()) as { id: number; name: string; type: string };
    expect(account).toMatchObject({ name: "Kreditkarte VR-Bank", type: "credit", iban: null });
    creditAccountId = account.id;

    // taucht in der Konto-Liste auf
    const { body: accounts } = await get("/api/accounts");
    expect(accounts.map((a: { name: string }) => a.name)).toContain("Kreditkarte VR-Bank");
  });

  it("b) legt die eigene transfer-Kategorie an; Duplikat → 409", async () => {
    const res = await app.request(
      "/api/categories",
      json({ name: "Kreditkarte (Aufladung)", kind: "transfer" })
    );
    expect(res.status).toBe(201);
    const category = (await res.json()) as { id: number };
    expect(category).toMatchObject({
      name: "Kreditkarte (Aufladung)",
      kind: "transfer",
      parent_id: null,
    });
    transferCatId = category.id;

    const dupe = await app.request(
      "/api/categories",
      json({ name: "Kreditkarte (Aufladung)", kind: "transfer" })
    );
    expect(dupe.status).toBe(409);
    expect(await dupe.json()).toEqual({ error: "Kategorie existiert bereits" });

    // 9 Seeds + 1 neue, das Duplikat hat nichts angelegt
    const { body: categories } = await get("/api/categories");
    expect(categories).toHaveLength(10);
  });

  it("c) zieht die bestehende Sparen/Depot-Umbuchung auf die neue Kategorie um", async () => {
    // Bestehende Giro-Buchung: die monatliche KK-Aufladung, bisher als
    // „Sparen/Depot" kategorisiert (Noahs Ausgangslage vor Phase 2b).
    const giroCsv = new TextEncoder().encode(
      "Buchungstag;Wertstellung;Betrag;Empfänger;Verwendungszweck\n" +
        "01.07.2026;01.07.2026;-500,00;VR-Bank Kreditkarte;Aufladung Kreditkarte Juli\n"
    );
    const imp = await importFile(giroCsv, "giro-juli.csv", "generic", 1);
    expect(imp.status).toBe(200);
    expect(imp.body).toMatchObject({ imported: 1, duplicates: 0 });

    const { body: txs } = await get("/api/transactions?month=2026-07");
    expect(txs).toHaveLength(1);
    giroTxId = (txs as Tx[])[0]!.id;

    // Ausgangslage herstellen: als Sparen/Depot kategorisiert
    const sparenId = seedCategoryId("Sparen/Depot");
    const asSparen = await patchCategory(giroTxId, sparenId);
    expect(asSparen.status).toBe(200);
    expect(asSparen.body.category_name).toBe("Sparen/Depot");

    // Der Gate-Schritt: Umzug auf die neue transfer-Kategorie
    const moved = await patchCategory(giroTxId, transferCatId);
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({
      category_id: transferCatId,
      category_name: "Kreditkarte (Aufladung)",
    });

    // GET zeigt den neuen category_name, Sparen/Depot ist leer
    const { body: after } = await get("/api/transactions?month=2026-07");
    expect((after as Tx[])[0]!.category_name).toBe("Kreditkarte (Aufladung)");
    const { body: sparen } = await get(`/api/transactions?categoryId=${sparenId}`);
    expect(sparen).toHaveLength(0);
  });

  it("d) importiert das VR-Fixture aufs KK-Konto; Re-Import ist komplett Duplikat", async () => {
    const first = await importFile(fixture("vr-bank.csv"), "vr-bank.csv", "vr-bank", creditAccountId);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      imported: 4,
      duplicates: 0,
      autoCategorized: 0, // keine Regeln angelegt
      uncategorized: 4,
    });
    expect(first.body.errors).toEqual([]);

    // Umlaute aus ISO-8859-1 + leerer Verwendungszweck kommen sauber an
    const { body: txs } = await get("/api/transactions?month=2026-07");
    const kk = (txs as Tx[]).filter((t) => t.account_id === creditAccountId);
    expect(kk.map((t) => t.counterparty).sort()).toEqual([
      "Bäckerei Grün",
      "Café Übersee GmbH",
      "Möbelhaus Süd AG",
      "Noah Prevost",
    ]);
    const cafe = kk.find((t) => t.counterparty === "Café Übersee GmbH");
    expect(cafe!.amount_cents).toBe(-2390);
    expect(cafe!.purpose ?? "").toBe(""); // leerer Verwendungszweck
    // Tausenderpunkt: -1.049,99 → -104999
    expect(kk.map((t) => t.amount_cents).sort((a, b) => a - b)).toEqual([
      -104999, -2390, -350, 50000,
    ]);

    const second = await importFile(fixture("vr-bank.csv"), "vr-bank.csv", "vr-bank", creditAccountId);
    expect(second.body).toMatchObject({ imported: 0, duplicates: 4 });
  });

  it("d2) Excel-Tab-Kopie derselben Abrechnung zählt nicht doppelt (Hash inhaltsbasiert)", async () => {
    // vr-bank-tab.csv = dieselben 4 Buchungen als Tab/UTF-8 (Copy aus Excel).
    // Der import_hash hängt am Inhalt, nicht am Dateinamen/Format → alles Duplikat.
    const res = await importFile(
      fixture("vr-bank-tab.csv"),
      "vr-bank-tab.csv",
      "vr-bank",
      creditAccountId
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ imported: 0, duplicates: 4 });
  });

  it("e) dieselbe VR-Datei aufs GIRO-Konto importiert erneut — Dedup ist pro Konto (gewollt)", async () => {
    const res = await importFile(fixture("vr-bank.csv"), "vr-bank.csv", "vr-bank", 1);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ imported: 4, duplicates: 0 });

    const countByAccount = (accountId: number) =>
      (
        db
          .prepare("SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?")
          .get(accountId) as { n: number }
      ).n;
    expect(countByAccount(1)).toBe(5); // 1 Aufladung + 4 VR-Kopien
    expect(countByAccount(creditAccountId)).toBe(4);
  });

  it("f1) Umbuchung ist neutral: zählt weder als Einnahme noch Ausgabe noch im Saldo", async () => {
    // Stand: Giro-Umbuchung -500 € (transfer), alle 8 VR-Zeilen (2 Konten) unkategorisiert
    const { status, body } = await get("/api/summary/month?month=2026-07");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      month: "2026-07",
      income_cents: 0,
      expense_cents: 0,
      transfer_cents: -50_000, // nur die Giro-Umbuchung, NICHT im Saldo
      uncategorized_cents: -115_478, // 2 × (50000 - 2390 - 104999 - 350)
      uncategorized_count: 8,
      saldo_cents: 0,
      savings_rate: null, // income 0 → null
    });
  });

  it("f2) KK-Ausgaben: erst uncategorized, nach Kategorisierung als expense im Gesamtbild", async () => {
    const { body: txs } = await get("/api/transactions?month=2026-07");
    const kk = (txs as Tx[]).filter((t) => t.account_id === creditAccountId);
    const byAmount = (cents: number) => kk.find((t) => t.amount_cents === cents)!;

    // KK-Seite der Aufladung (+500 €) → transfer-Kategorie: Umbuchung komplett neutral
    await patchCategory(byAmount(50_000).id, transferCatId);
    // zwei der drei KK-Ausgaben kategorisieren, Café (-23,90) bleibt erstmal offen
    await patchCategory(byAmount(-104_999).id, seedCategoryId("Sonstiges"));
    await patchCategory(byAmount(-350).id, seedCategoryId("Lebensmittel"));

    const mid = await get("/api/summary/month?month=2026-07");
    expect(mid.body).toMatchObject({
      income_cents: 0,
      expense_cents: -105_349, // -104999 + -350: kategorisierte KK-Ausgaben sind Ausgaben
      transfer_cents: 0, // -50000 (Giro) + 50000 (KK) — Umbuchung hebt sich auf
      uncategorized_cents: -60_129, // Café -2390 + Giro-VR-Kopien -57739
      uncategorized_count: 5,
      saldo_cents: -105_349,
    });

    // Café nachkategorisieren → wandert von uncategorized nach expense
    await patchCategory(byAmount(-2_390).id, seedCategoryId("Freizeit"));

    const { body } = await get("/api/summary/month?month=2026-07");
    expect(body).toMatchObject({
      income_cents: 0,
      expense_cents: -107_739, // alle 3 KK-Ausgaben
      transfer_cents: 0,
      uncategorized_cents: -57_739, // nur noch die Giro-VR-Kopien aus Step e
      uncategorized_count: 4,
      saldo_cents: -107_739,
      savings_rate: null,
    });

    // byCategory: absteigend nach |sumCents|, Umbuchung als 0-Summe mit 2 Buchungen
    const byCategory = body.byCategory as Array<{
      name: string;
      sumCents: number;
      count: number;
    }>;
    expect(byCategory.map((c) => [c.name, c.sumCents])).toEqual([
      ["Sonstiges", -104_999],
      ["Unkategorisiert", -57_739],
      ["Freizeit", -2_390],
      ["Lebensmittel", -350],
      ["Kreditkarte (Aufladung)", 0],
    ]);
    expect(byCategory.find((c) => c.name === "Kreditkarte (Aufladung)")!.count).toBe(2);
  });

  it("f3) Konto-Filter trennt sauber: KK-Konto nur Ausgaben+Aufladung, Giro nur Umbuchung+Kopien", async () => {
    const kk = await get(`/api/summary/month?month=2026-07&accountId=${creditAccountId}`);
    expect(kk.body).toMatchObject({
      income_cents: 0,
      expense_cents: -107_739,
      transfer_cents: 50_000,
      uncategorized_cents: 0,
      uncategorized_count: 0,
      saldo_cents: -107_739,
    });

    const giro = await get("/api/summary/month?month=2026-07&accountId=1");
    expect(giro.body).toMatchObject({
      income_cents: 0,
      expense_cents: 0,
      transfer_cents: -50_000,
      uncategorized_cents: -57_739,
      uncategorized_count: 4,
      saldo_cents: 0,
    });
  });
});

describe("Gate 2b — kaputte Eingaben (frische DB pro Test)", () => {
  let db: Database;
  let app: Hono;

  beforeEach(() => {
    db = createTestDb();
    app = createApp(db);
  });

  it("g) POST /api/accounts mit type 'quatsch' → 400, legt nichts an", async () => {
    const res = await app.request("/api/accounts", json({ name: "Kaffeekasse", type: "quatsch" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toHaveProperty("error");
    expect(db.prepare("SELECT COUNT(*) AS n FROM accounts").get()).toEqual({ n: 1 }); // nur Seed
  });

  it("g) POST /api/categories mit kind 'quatsch' → 400, legt nichts an", async () => {
    const res = await app.request("/api/categories", json({ name: "Diverses", kind: "quatsch" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toHaveProperty("error");
    expect(db.prepare("SELECT COUNT(*) AS n FROM categories").get()).toEqual({ n: 9 }); // nur Seeds
  });
});
