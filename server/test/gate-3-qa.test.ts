import { beforeEach, describe, expect, it } from "vitest";
import type { Hono } from "hono";
import type { Database } from "better-sqlite3";
import { createApp } from "../src/app";
import { createTestDb } from "./helpers";
import { monthsNeeded, projectedTargetMonth } from "../src/lib/goals-math";
import { shiftMonth } from "../src/lib/months";

/**
 * QA — adversarial gate check for phase 3 (savings goals).
 *
 * The gate is: "Ein reales Sparziel von Noah ist angelegt und die berechnete
 * Monatsrate stimmt handnachgerechnet." These tests try to BREAK the window
 * model of decisions.md 2026-07-17, not to confirm it. Everything runs over the
 * HTTP API (not just the math unit), because the gate is about what Noah sees.
 *
 * Every expectation is hand-computed in a comment. If one fails, either the
 * code or the documented model is wrong — QA does not fix, it reports.
 */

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

async function createGoal(body: unknown): Promise<number> {
  const res = await app.request("/api/goals", jsonReq("POST", body));
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

/** The goal as the UI would see it in `currentMonth`. */
async function view(goalId: number, currentMonth: string): Promise<GoalView> {
  const res = await app.request(`/api/goals?currentMonth=${currentMonth}`);
  expect(res.status).toBe(200);
  const goals = (await res.json()) as GoalView[];
  const goal = goals.find((g) => g.id === goalId);
  expect(goal, `Ziel ${goalId} fehlt in GET /api/goals`).toBeDefined();
  return goal as GoalView;
}

async function allocate(goalId: number, month: string, amountCents: number): Promise<void> {
  const res = await app.request(
    `/api/goals/${goalId}/allocations/${month}`,
    jsonReq("PUT", { amountCents })
  );
  expect(res.status).toBe(200);
}

// ---------------------------------------------------------------------------
// 1. The gate case itself — over HTTP, not just the math unit
// ---------------------------------------------------------------------------

describe("GATE: der Handrechnungs-Fall über die HTTP-API", () => {
  it("1.200 EUR bis 2027-06, jetzt Juli 2026 -> 12 offene Monate, 100,00 EUR/Monat", async () => {
    // Noahs Handrechnung: Juli, Aug, Sep, Okt, Nov, Dez, Jan, Feb, Mär, Apr,
    // Mai, Jun = 12 Monate. 120000 Cent / 12 = 10000 Cent = 100,00 EUR.
    const id = await createGoal({
      name: "Notgroschen",
      targetCents: 120000,
      targetDate: "2027-06-30",
    });
    const goal = await view(id, "2026-07");

    expect(goal.months_remaining).toBe(12);
    expect(goal.required_monthly_cents).toBe(10000);
    expect(goal.saved_cents).toBe(0);
    expect(goal.remaining_cents).toBe(120000);
    expect(goal.overdue).toBe(false);
    expect(goal.progress).toBe(0);
  });

  it("zählt nur den Monat des Zieldatums, nie den Tag (Monats-Granularität)", async () => {
    // 2027-06-01 und 2027-06-30 muessen dieselbe Rate ergeben — der Server hat
    // keine Uhr und darf den Tag nicht interpretieren (decisions.md 2026-07-16).
    const first = await createGoal({ name: "Erster", targetCents: 120000, targetDate: "2027-06-01" });
    const last = await createGoal({ name: "Letzter", targetCents: 120000, targetDate: "2027-06-30" });

    const a = await view(first, "2026-07");
    const b = await view(last, "2026-07");
    expect(a.months_remaining).toBe(b.months_remaining);
    expect(a.required_monthly_cents).toBe(b.required_monthly_cents);
    expect(a.required_monthly_cents).toBe(10000);
  });
});

// ---------------------------------------------------------------------------
// 2. THE central invariant: "wer die angezeigte Rate zahlt, erreicht das Ziel"
// ---------------------------------------------------------------------------

/**
 * Walk month by month from `startMonth` to the goal's target month. In each
 * month: read the rate the UI would show, book exactly that rate, step on.
 * This is the whole feature in one loop — if this drifts, the app lies.
 */
async function payTheDisplayedRate(
  goalId: number,
  startMonth: string,
  targetMonth: string
): Promise<{ rates: number[]; finalSaved: number; finalView: GoalView }> {
  const rates: number[] = [];
  let month = startMonth;
  for (;;) {
    const goal = await view(goalId, month);
    const rate = goal.required_monthly_cents;
    // Inside the walk the window is never empty, so the rate is never null.
    expect(rate, `required_monthly_cents ist null in ${month}`).not.toBeNull();
    if (rate !== null && rate > 0) {
      rates.push(rate);
      await allocate(goalId, month, rate);
    }
    if (month === targetMonth) break;
    month = shiftMonth(month, 1);
  }
  const finalView = await view(goalId, targetMonth);
  return { rates, finalSaved: finalView.saved_cents, finalView };
}

describe("INVARIANTE: die angezeigte Rate zahlen -> Ziel erreicht, Rate steigt nie", () => {
  it("(i) glatt teilbar: 1.200 EUR / 12 Monate — jede Rate 10000, Ziel exakt getroffen", async () => {
    // Handrechnung: 12 x 10000 = 120000. Die Rate darf in KEINEM Monat springen —
    // genau das war der Defekt des verworfenen exklusiven Fensters.
    const id = await createGoal({ name: "Glatt", targetCents: 120000, targetDate: "2027-06-30" });
    const { rates, finalSaved } = await payTheDisplayedRate(id, "2026-07", "2027-06");

    expect(rates).toHaveLength(12);
    expect(rates.every((r) => r === 10000)).toBe(true);
    expect(finalSaved).toBe(120000);
    expect(finalSaved).toBeGreaterThanOrEqual(120000);
  });

  it("(ii) unteilbar: 1.000 EUR / 7 Monate — letzte Rate KLEINER, nie fehlend, Ziel erreicht", async () => {
    // Handrechnung (target 100000, Fenster Jul 2026..Jan 2027 = 7):
    //   Jul: ceil(100000/7) = 14286, saved 14286
    //   Aug: ceil(85714/6)  = 14286, saved 28572
    //   Sep: ceil(71428/5)  = 14286, saved 42858
    //   Okt: ceil(57142/4)  = 14286, saved 57144
    //   Nov: ceil(42856/3)  = 14286, saved 71430
    //   Dez: ceil(28570/2)  = 14285, saved 85715   <- faellt (Rest wird glatt)
    //   Jan: ceil(14285/1)  = 14285, saved 100000  <- exakt das Ziel
    const id = await createGoal({ name: "Unteilbar", targetCents: 100000, targetDate: "2027-01-31" });
    const { rates, finalSaved } = await payTheDisplayedRate(id, "2026-07", "2027-01");

    expect(rates).toEqual([14286, 14286, 14286, 14286, 14286, 14285, 14285]);
    expect(finalSaved).toBe(100000);
    // Die letzte Rate ist kleiner als die erste — nie groesser, und nie 0/fehlend.
    expect(rates[rates.length - 1]).toBeLessThan(rates[0] as number);
    expect(rates.every((r) => r > 0)).toBe(true);
  });

  it("die Rate steigt in keiner Konstellation an (monoton fallend), Ziel immer erreicht", async () => {
    // Adversarial: viele Kombinationen aus Restcent-Zielen und Fensterlaengen.
    // Wer die Rate zahlt, muss IMMER >= Ziel landen, und die Anzeige darf nie
    // nach oben springen ("die App bestraft, wer tut was sie sagt").
    const cases: Array<{ target: number; months: number }> = [
      { target: 100003, months: 7 }, // Restcent
      { target: 1, months: 12 }, // 1 Cent auf 12 Monate
      { target: 99999, months: 2 },
      { target: 100000, months: 1 },
      { target: 333333, months: 11 },
      { target: 7000000001, months: 3 }, // Float-Falle
      { target: 120000, months: 13 }, // ueber die Jahresgrenze
    ];

    for (const { target, months } of cases) {
      const freshDb = createTestDb();
      const freshApp = createApp(freshDb);
      db = freshDb;
      app = freshApp;

      const start = "2026-07";
      const targetMonth = shiftMonth(start, months - 1);
      const id = await createGoal({
        name: `T${target}/${months}`,
        targetCents: target,
        targetDate: `${targetMonth}-28`,
      });
      const { rates, finalSaved } = await payTheDisplayedRate(id, start, targetMonth);

      expect(finalSaved, `Ziel ${target}/${months} verfehlt`).toBeGreaterThanOrEqual(target);
      for (let i = 1; i < rates.length; i++) {
        expect(
          rates[i] as number,
          `Rate steigt in Fall ${target}/${months}: ${rates[i - 1]} -> ${rates[i]}`
        ).toBeLessThanOrEqual(rates[i - 1] as number);
      }
      // Ueberzahlung bleibt unter einer Rate (kein systematisches Ueberspar-Leck)
      expect(finalSaved - target).toBeLessThan(rates[0] as number);
    }
  });

  it("Rundungs-Drift: 1.000,03 EUR / 7 Monate — Summe >= Ziel, Ueberzahlung < 1 Rate", async () => {
    // Handrechnung (target 100003, 7 Monate):
    //   Jul: ceil(100003/7) = 14287, saved 14287
    //   Aug: ceil(85716/6)  = 14286, saved 28573
    //   Sep: ceil(71430/5)  = 14286, saved 42859
    //   Okt: ceil(57144/4)  = 14286, saved 57145
    //   Nov: ceil(42858/3)  = 14286, saved 71431
    //   Dez: ceil(28572/2)  = 14286, saved 85717
    //   Jan: ceil(14286/1)  = 14286, saved 100003 -> exakt, Ueberzahlung 0
    const id = await createGoal({ name: "Restcent", targetCents: 100003, targetDate: "2027-01-31" });
    const { rates, finalSaved, finalView } = await payTheDisplayedRate(id, "2026-07", "2027-01");

    expect(rates).toEqual([14287, 14286, 14286, 14286, 14286, 14286, 14286]);
    expect(finalSaved).toBeGreaterThanOrEqual(100003);
    expect(finalSaved - 100003).toBeLessThan(14287);
    expect(finalView.remaining_cents).toBe(0);
    expect(finalView.progress).toBeGreaterThanOrEqual(1);
  });

  it("Stabilitaet: die Rate springt nicht, wenn man exakt die geforderte Rate zuweist", async () => {
    // Der Kern der Fenster-Entscheidung: zuweisen -> Monat verlaesst das Fenster
    // UND der fehlende Betrag sinkt um denselben Anteil -> dieselbe Rate.
    const id = await createGoal({ name: "Stabil", targetCents: 120000, targetDate: "2027-06-30" });
    const before = await view(id, "2026-07");
    expect(before.required_monthly_cents).toBe(10000);

    await allocate(id, "2026-07", 10000);
    const after = await view(id, "2026-07"); // gleicher currentMonth!

    // 110000 offen auf 11 offene Monate (Juli ist raus) = weiterhin 10000
    expect(after.required_monthly_cents).toBe(10000);
    expect(after.months_remaining).toBe(11);
    expect(after.saved_cents).toBe(10000);
  });
});

// ---------------------------------------------------------------------------
// 3. Randfaelle des Fensters
// ---------------------------------------------------------------------------

describe("Fenster-Randfaelle", () => {
  it("Zielmonat == currentMonth, UNZUGEWIESEN -> Fenster 1, Rate = volle Restsumme", async () => {
    // Der bewusst gekippte Fall (decisions.md 2026-07-17): der laufende Monat
    // zaehlt, also ist die ganze Restsumme diesen Monat faellig.
    const id = await createGoal({ name: "Jetzt", targetCents: 50000, targetDate: "2026-07-31" });
    const goal = await view(id, "2026-07");

    expect(goal.months_remaining).toBe(1);
    expect(goal.required_monthly_cents).toBe(50000);
    expect(goal.overdue).toBe(false); // der Monat laeuft noch
  });

  it("Zielmonat == currentMonth, ZUGEWIESEN -> Fenster 0, Rate null, nicht overdue", async () => {
    const id = await createGoal({ name: "Jetzt bezahlt", targetCents: 50000, targetDate: "2026-07-31" });
    await allocate(id, "2026-07", 20000);
    const goal = await view(id, "2026-07");

    // Kein offener Monat mehr -> keine Monatsrate. remaining_cents (30000) ist
    // die einzige aussagekraeftige Zahl (Rendering-Hinweis in api.md).
    expect(goal.months_remaining).toBe(0);
    expect(goal.required_monthly_cents).toBeNull();
    expect(goal.remaining_cents).toBe(30000);
    expect(goal.overdue).toBe(false);
  });

  it("Zieldatum in der Vergangenheit -> Fenster 0, Rate null, overdue true", async () => {
    const id = await createGoal({ name: "Verpasst", targetCents: 50000, targetDate: "2025-12-31" });
    const goal = await view(id, "2026-07");

    expect(goal.months_remaining).toBe(0);
    expect(goal.required_monthly_cents).toBeNull();
    expect(goal.remaining_cents).toBe(50000);
    expect(goal.overdue).toBe(true);
  });

  it("ueberfaelliges, aber erfuelltes Ziel ist NICHT overdue", async () => {
    const id = await createGoal({ name: "Spaet erfuellt", targetCents: 50000, targetDate: "2025-12-31" });
    await allocate(id, "2025-11", 50000);
    const goal = await view(id, "2026-07");

    expect(goal.remaining_cents).toBe(0);
    expect(goal.overdue).toBe(false); // erreicht ist erreicht
    expect(goal.months_remaining).toBe(0);
    expect(goal.required_monthly_cents).toBeNull(); // leeres Fenster gewinnt ueber "erreicht"
  });

  it("uebererfuelltes Ziel: remaining 0, progress > 1, Rate 0 (Fenster offen)", async () => {
    const id = await createGoal({ name: "Uebersparen", targetCents: 100000, targetDate: "2027-06-30" });
    await allocate(id, "2026-05", 150000); // Vormonat: zaehlt in saved, schrumpft das Fenster nicht

    const goal = await view(id, "2026-07");
    expect(goal.saved_cents).toBe(150000);
    expect(goal.remaining_cents).toBe(0); // NIE negativ
    expect(goal.progress).toBeCloseTo(1.5, 10);
    expect(goal.months_remaining).toBe(12); // Jul..Jun, die Mai-Zuweisung liegt ausserhalb
    expect(goal.required_monthly_cents).toBe(0); // erreicht, aber Fenster offen -> 0, nicht null
  });

  it("Ziel ohne Zieldatum: keine Restmonate, keine Rate, aber Fortschritt", async () => {
    const id = await createGoal({ name: "Irgendwann", targetCents: 100000, targetDate: null });
    await allocate(id, "2026-07", 25000);
    const goal = await view(id, "2026-07");

    expect(goal.target_date).toBeNull();
    expect(goal.months_remaining).toBeNull();
    expect(goal.required_monthly_cents).toBeNull();
    expect(goal.remaining_cents).toBe(75000);
    expect(goal.progress).toBeCloseTo(0.25, 10);
    expect(goal.overdue).toBe(false);
  });

  it("Jahresgrenze: Nov 2026 -> Feb 2027 = 4 offene Monate", async () => {
    // Handrechnung: Nov, Dez, Jan, Feb = 4. 40000/4 = 10000.
    const id = await createGoal({ name: "Winter", targetCents: 40000, targetDate: "2027-02-28" });
    const goal = await view(id, "2026-11");

    expect(goal.months_remaining).toBe(4);
    expect(goal.required_monthly_cents).toBe(10000);
  });

  it("Zuweisung exakt im Zielmonat schrumpft das Fenster", async () => {
    // Fenster Jul..Dez = 6; Dez zugewiesen -> 5 offene Monate.
    // missing = 120000 - 20000 = 100000 auf 5 -> 20000.
    const id = await createGoal({ name: "Zielmonat", targetCents: 120000, targetDate: "2026-12-31" });
    await allocate(id, "2026-12", 20000);
    const goal = await view(id, "2026-07");

    expect(goal.months_remaining).toBe(5);
    expect(goal.required_monthly_cents).toBe(20000);
    expect(goal.saved_cents).toBe(20000);
  });

  it("Zuweisung NACH dem Zielmonat zaehlt in saved, schrumpft das Fenster NICHT", async () => {
    // Fenster Jul..Dez = 6 bleibt 6; saved 30000 -> missing 90000 / 6 = 15000.
    const id = await createGoal({ name: "Danach", targetCents: 120000, targetDate: "2026-12-31" });
    await allocate(id, "2027-03", 30000);
    const goal = await view(id, "2026-07");

    expect(goal.months_remaining).toBe(6);
    expect(goal.saved_cents).toBe(30000);
    expect(goal.required_monthly_cents).toBe(15000);
  });

  it("Zuweisung in einem vergangenen Monat zaehlt in saved, schrumpft das Fenster NICHT", async () => {
    // Fenster Jul..Dez = 6; saved 60000 -> missing 60000 / 6 = 10000.
    const id = await createGoal({ name: "Vorher", targetCents: 120000, targetDate: "2026-12-31" });
    await allocate(id, "2026-04", 60000);
    const goal = await view(id, "2026-07");

    expect(goal.months_remaining).toBe(6);
    expect(goal.saved_cents).toBe(60000);
    expect(goal.required_monthly_cents).toBe(10000);
  });

  it("keine Doppelzaehlung: kuenftige Zuweisung im Fenster zaehlt genau einmal", async () => {
    // Der zweite Defekt des verworfenen Modells. Fenster Jul..Jun = 12,
    // Sep zugewiesen (20000) -> 11 offene Monate, missing 100000 -> ceil/11 = 9091.
    // Wer 11 x 9091 zahlt: 100001 + 20000 = 120001 >= 120000. Erreicht.
    const id = await createGoal({ name: "Kuenftig", targetCents: 120000, targetDate: "2027-06-30" });
    await allocate(id, "2026-09", 20000);
    const goal = await view(id, "2026-07");

    expect(goal.months_remaining).toBe(11);
    expect(goal.saved_cents).toBe(20000);
    expect(goal.required_monthly_cents).toBe(9091);
  });

  it("Ziel mit kuenftiger Zuweisung: die Rate zahlen erreicht das Ziel trotzdem", async () => {
    // Sep ist mit 20000 vorgemerkt. Alle uebrigen 11 Monate zur angezeigten Rate
    // zahlen -> saved muss >= 120000 sein. (Der Simulator ueberspringt Sep nicht,
    // sondern liest in jedem Monat die dann gueltige Rate.)
    const id = await createGoal({ name: "Mix", targetCents: 120000, targetDate: "2027-06-30" });
    await allocate(id, "2026-09", 20000);

    let month = "2026-07";
    const rates: number[] = [];
    for (;;) {
      const goal = await view(id, month);
      const rate = goal.required_monthly_cents;
      const alreadyAllocated = goal.allocations.some((a) => a.month === month);
      if (!alreadyAllocated && rate !== null && rate > 0) {
        rates.push(rate);
        await allocate(id, month, rate);
      }
      if (month === "2027-06") break;
      month = shiftMonth(month, 1);
    }

    const final = await view(id, "2027-06");
    expect(final.saved_cents).toBeGreaterThanOrEqual(120000);
    expect(final.remaining_cents).toBe(0);
    for (let i = 1; i < rates.length; i++) {
      expect(rates[i] as number).toBeLessThanOrEqual(rates[i - 1] as number);
    }
  });
});

// ---------------------------------------------------------------------------
// 4. Was-wäre-wenn: Server- vs. Client-Formeln
// ---------------------------------------------------------------------------

/**
 * The client port lives in web/src/lib/goalsMath.ts and must NOT be imported
 * here (separate workspace). Instead every expectation below is copied verbatim
 * from web/src/lib/goalsMath.test.ts and asserted against the SERVER
 * implementation. If a value drifts, the two suites disagree and the what-if
 * slider would jump on the next reload.
 */
describe("Was-wäre-wenn: Server-Kern erfuellt die Erwartungswerte der Web-Suite", () => {
  it("monthsNeeded — alle Faelle aus web/src/lib/goalsMath.test.ts", () => {
    expect(monthsNeeded(120000, 0, 10000)).toBe(12);
    expect(monthsNeeded(120000, 0, 11000)).toBe(11);
    expect(monthsNeeded(100, 0, 3)).toBe(34); // ceil(100/3) = 34, nicht 33
    expect(monthsNeeded(120000, 50000, 10000)).toBe(7);
    expect(monthsNeeded(120000, 120000, 10000)).toBe(0);
    expect(monthsNeeded(120000, 150000, 10000)).toBe(0);
    expect(monthsNeeded(120000, 0, 0)).toBeNull();
    expect(monthsNeeded(120000, 0, -500)).toBeNull();
    expect(monthsNeeded(120000, 120000, 0)).toBe(0); // "erreicht" gewinnt ueber "Rate <= 0"
    expect(monthsNeeded(120001, 120000, 1)).toBe(1);
    expect(monthsNeeded(7000000001, 0, 3)).toBe(2333333334); // Float-Falle
  });

  it("projectedTargetMonth — alle Faelle aus web/src/lib/goalsMath.test.ts", () => {
    expect(projectedTargetMonth("2026-07", 12, false)).toBe("2027-06");
    expect(projectedTargetMonth("2026-07", 1, false)).toBe("2026-07");
    expect(projectedTargetMonth("2026-07", 6, false)).toBe("2026-12");
    expect(projectedTargetMonth("2026-07", 11, true)).toBe("2027-06");
    expect(projectedTargetMonth("2026-07", 1, true)).toBe("2026-08");
    expect(projectedTargetMonth("2026-07", 0, false)).toBe("2026-07");
    expect(projectedTargetMonth("2026-07", 0, true)).toBe("2026-07");
    expect(projectedTargetMonth("2026-07", monthsNeeded(120000, 0, 0), false)).toBeNull();
    expect(projectedTargetMonth("2026-12", 2, false)).toBe("2027-01");
    expect(projectedTargetMonth("2026-12", 2, true)).toBe("2027-02");
  });

  it("Rundreise: die Server-Rate ergibt im Was-wäre-wenn wieder den Zielmonat", async () => {
    // Gate-Fall: required_monthly_cents aus der API in den Slider getippt muss
    // exakt das target_date treffen — sonst widersprechen sich zwei Zahlen auf
    // demselben Screen.
    const id = await createGoal({ name: "Rundreise", targetCents: 120000, targetDate: "2027-06-30" });
    const goal = await view(id, "2026-07");

    const needed = monthsNeeded(goal.target_cents, goal.saved_cents, goal.required_monthly_cents as number);
    expect(needed).toBe(12);
    const currentMonthAllocated = goal.allocations.some((a) => a.month === "2026-07");
    expect(projectedTargetMonth("2026-07", needed, currentMonthAllocated)).toBe("2027-06");
    expect(goal.target_date?.slice(0, 7)).toBe("2027-06");
  });

  it("Rundreise nach Zuweisung: Zielmonat bleibt stehen (Anzeige springt nicht)", async () => {
    const id = await createGoal({ name: "Rundreise 2", targetCents: 120000, targetDate: "2027-06-30" });
    await allocate(id, "2026-07", 10000);
    const goal = await view(id, "2026-07");

    // saved 10000, Rate weiterhin 10000 -> 11 Zahlungen ab August -> Juni 2027
    expect(goal.required_monthly_cents).toBe(10000);
    const needed = monthsNeeded(goal.target_cents, goal.saved_cents, 10000);
    expect(needed).toBe(11);
    expect(projectedTargetMonth("2026-07", needed, true)).toBe("2027-06");
  });
});

// ---------------------------------------------------------------------------
// 5. Vertrags-Details, die das Gate kippen koennten
// ---------------------------------------------------------------------------

describe("API-Vertrag (api.md) gegen das Verhalten", () => {
  it("GET /api/goals ohne currentMonth -> 400", async () => {
    const res = await app.request("/api/goals");
    expect(res.status).toBe(400);
  });

  it("GET /api/goals mit kaputtem currentMonth -> 400", async () => {
    for (const bad of ["2026-7", "2026-13", "26-07", "2026-00", ""]) {
      const res = await app.request(`/api/goals?currentMonth=${bad}`);
      expect(res.status, `currentMonth="${bad}" muesste 400 sein`).toBe(400);
    }
  });

  it("POST /api/goals lehnt kalendarisch unmoegliche Zieldaten ab, akzeptiert Schalttage", async () => {
    for (const bad of ["2027-02-31", "2027-02-29", "2027-13-01", "2027-6-30"]) {
      const res = await app.request(
        "/api/goals",
        jsonReq("POST", { name: "X", targetCents: 1000, targetDate: bad })
      );
      expect(res.status, `targetDate="${bad}" muesste 400 sein`).toBe(400);
    }
    const ok = await app.request(
      "/api/goals",
      jsonReq("POST", { name: "Schaltjahr", targetCents: 1000, targetDate: "2028-02-29" })
    );
    expect(ok.status).toBe(201);
  });

  it("PUT allocation mit 0 loescht, negative/zu grosse Betraege -> 400", async () => {
    const id = await createGoal({ name: "Alloc", targetCents: 100000, targetDate: "2027-06-30" });
    await allocate(id, "2026-07", 5000);

    const zero = await app.request(`/api/goals/${id}/allocations/2026-07`, jsonReq("PUT", { amountCents: 0 }));
    expect(zero.status).toBe(200);
    expect(await zero.json()).toEqual({ allocation: null });
    expect((await view(id, "2026-07")).allocations).toHaveLength(0);

    for (const bad of [-1, 1.5, 1_000_000_000_001]) {
      const res = await app.request(`/api/goals/${id}/allocations/2026-07`, jsonReq("PUT", { amountCents: bad }));
      expect(res.status, `amountCents=${bad} muesste 400 sein`).toBe(400);
    }
  });

  it("PUT ist idempotent: zweimal derselbe Aufruf = ein Zustand, keine Zweitzeile", async () => {
    const id = await createGoal({ name: "Idempotent", targetCents: 100000, targetDate: "2027-06-30" });
    await allocate(id, "2026-07", 5000);
    await allocate(id, "2026-07", 5000);
    const goal = await view(id, "2026-07");

    expect(goal.allocations).toHaveLength(1);
    expect(goal.saved_cents).toBe(5000);
  });

  it("Geld bleibt Integer: SUM ueber die Zuweisungen ist nie 'real'", async () => {
    const id = await createGoal({ name: "Integer", targetCents: 1_000_000_000_000, targetDate: "2027-06-30" });
    await allocate(id, "2026-07", 1_000_000_000_000);
    const goal = await view(id, "2026-07");

    expect(Number.isSafeInteger(goal.saved_cents)).toBe(true);
    const typeofRow = db
      .prepare("SELECT typeof(amount_cents) AS t FROM goal_allocations WHERE goal_id = ?")
      .get(id) as { t: string };
    expect(typeofRow.t).toBe("integer");
  });
});
