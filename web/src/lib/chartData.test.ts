import { describe, expect, it } from "vitest";
import type { CategorySeries, MonthTotals } from "./api";
import { buildBarRows, buildTrendRows } from "./chartData";

describe("buildBarRows", () => {
  it("übernimmt Einnahmen und negiert die (negativen) Ausgaben-Summen", () => {
    const totals: MonthTotals[] = [
      {
        month: "2026-06",
        income_cents: 250000,
        expense_cents: -125100,
        saldo_cents: 124900,
      },
      { month: "2026-07", income_cents: 0, expense_cents: 0, saldo_cents: 0 },
    ];
    expect(buildBarRows(totals)).toEqual([
      { label: "Jun 26", income: 250000, expense: 125100 },
      { label: "Jul 26", income: 0, expense: 0 },
    ]);
  });

  it("erzeugt für leere Monate +0, nicht -0", () => {
    const totals: MonthTotals[] = [
      { month: "2026-07", income_cents: 0, expense_cents: 0, saldo_cents: 0 },
    ];
    const row = buildBarRows(totals)[0];
    expect(Object.is(row?.expense, 0)).toBe(true);
  });

  it("negiert statt Math.abs — robust, falls der Vertrag expense <= 0 je bricht", () => {
    const totals: MonthTotals[] = [
      { month: "2026-05", income_cents: 0, expense_cents: 4200, saldo_cents: 4200 },
    ];
    expect(buildBarRows(totals)[0]).toEqual({
      label: "Mai 26",
      income: 0,
      expense: -4200,
    });
  });
});

describe("buildTrendRows", () => {
  it("negiert Ausgaben-Summen; Reihen-Keys sind categoryId als String", () => {
    const series: CategorySeries[] = [
      {
        categoryId: 3,
        name: "Lebensmittel",
        kind: "expense",
        months: [
          { month: "2026-05", sumCents: -20050 },
          { month: "2026-06", sumCents: -18000 },
          { month: "2026-07", sumCents: 0 },
        ],
      },
    ];
    expect(buildTrendRows(["2026-05", "2026-06", "2026-07"], series)).toEqual([
      { label: "Mai 26", "3": 20050 },
      { label: "Jun 26", "3": 18000 },
      { label: "Jul 26", "3": 0 },
    ]);
  });

  it("lässt Netto-Erstattungs-Monate unter null dippen statt sie als Ausgabe zu zeigen", () => {
    const refund: CategorySeries[] = [
      {
        categoryId: 7,
        name: "Freizeit",
        kind: "expense",
        months: [{ month: "2026-06", sumCents: 5000 }],
      },
    ];
    const rows = buildTrendRows(["2026-06"], refund);
    expect(rows[0]?.["7"]).toBe(-5000);
  });

  it("richtet Werte am Monats-String aus, nicht am Array-Index", () => {
    const shifted: CategorySeries[] = [
      {
        categoryId: 5,
        name: "Mobilität",
        kind: "expense",
        months: [
          { month: "2026-06", sumCents: -1000 },
          { month: "2026-07", sumCents: -2000 },
        ],
      },
    ];
    // range starts one month before the series — values must not shift left
    const rows = buildTrendRows(["2026-05", "2026-06", "2026-07"], shifted);
    expect(rows.map((r) => r["5"])).toEqual([0, 1000, 2000]);
  });

  it("verarbeitet mehrere Serien und füllt fehlende Monate mit 0", () => {
    const multi: CategorySeries[] = [
      {
        categoryId: 1,
        name: "Miete",
        kind: "expense",
        months: [{ month: "2026-06", sumCents: -90000 }],
      },
      {
        categoryId: 2,
        name: "Abos",
        kind: "expense",
        months: [{ month: "2026-07", sumCents: -1500 }],
      },
    ];
    expect(buildTrendRows(["2026-06", "2026-07"], multi)).toEqual([
      { label: "Jun 26", "1": 90000, "2": 0 },
      { label: "Jul 26", "1": 0, "2": 1500 },
    ]);
  });

  it("liefert bei leerem range bzw. leeren Serien nur Label-Zeilen", () => {
    expect(buildTrendRows([], [])).toEqual([]);
    expect(buildTrendRows(["2026-07"], [])).toEqual([{ label: "Jul 26" }]);
  });
});

describe("Achsenbeschriftung nach Sprache (Phase 7)", () => {
  it("beschriftet die Balken englisch, ohne die Zahlen anzufassen", () => {
    const totals: MonthTotals[] = [
      { month: "2026-03", income_cents: 250000, expense_cents: -125100, saldo_cents: 124900 },
    ];
    expect(buildBarRows(totals, "en")).toEqual([
      { label: "Mar 26", income: 250000, expense: 125100 },
    ]);
    // Same numbers, only the label differs.
    expect(buildBarRows(totals, "de")[0]).toEqual({
      label: "Mär 26",
      income: 250000,
      expense: 125100,
    });
  });

  it("beschriftet die Trendzeilen englisch", () => {
    const series: CategorySeries[] = [
      {
        categoryId: 3,
        name: "Lebensmittel",
        kind: "expense",
        months: [{ month: "2026-12", sumCents: -20050 }],
      },
    ];
    expect(buildTrendRows(["2026-12"], series, "en")).toEqual([
      { label: "Dec 26", "3": 20050 },
    ]);
  });
});
