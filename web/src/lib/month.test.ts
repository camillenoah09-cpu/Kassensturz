import { describe, expect, it } from "vitest";
import {
  lastMonths,
  monthLabel,
  monthLabelFromDate,
  monthName,
  monthShortLabel,
  shiftMonth,
} from "./month";

describe("monthLabelFromDate", () => {
  it("verwirft den Tag und zeigt Monat + Jahr", () => {
    expect(monthLabelFromDate("2027-06-30")).toBe("Juni 2027");
    expect(monthLabelFromDate("2026-01-01")).toBe("Januar 2026");
  });

  it("kennt keine Zeitzonen-Verschiebung: der Erste bleibt im selben Monat", () => {
    // Ein Date-Objekt könnte hier UTC-bedingt in den Vormonat rutschen —
    // String-Zerlegung kann das prinzipiell nicht.
    expect(monthLabelFromDate("2026-03-01")).toBe("März 2026");
    expect(monthLabelFromDate("2026-12-31")).toBe("Dezember 2026");
  });

  it("reicht unlesbare Eingabe durch, statt die Liste zu sprengen", () => {
    expect(monthLabelFromDate("2027-13-01")).toBe("2027-13-01");
    expect(monthLabelFromDate("Unfug")).toBe("Unfug");
    expect(monthLabelFromDate("")).toBe("");
  });
});

describe("shiftMonth", () => {
  it("geht über die Jahresgrenze vorwärts (Dez → Jan)", () => {
    expect(shiftMonth("2025-12", 1)).toBe("2026-01");
  });

  it("geht über die Jahresgrenze rückwärts (Jan → Dez)", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("verschiebt um mehr als 12 Monate", () => {
    expect(shiftMonth("2026-07", 13)).toBe("2027-08");
    expect(shiftMonth("2026-07", 24)).toBe("2028-07");
  });

  it("verschiebt um negative Deltas über mehrere Jahre", () => {
    expect(shiftMonth("2026-03", -15)).toBe("2024-12");
    expect(shiftMonth("2026-01", -13)).toBe("2024-12");
  });

  it("lässt den Monat bei delta 0 unverändert", () => {
    expect(shiftMonth("2026-07", 0)).toBe("2026-07");
  });

  it("wirft bei ungültigem Input statt NaN zu propagieren", () => {
    expect(() => shiftMonth("2026-13", 1)).toThrow();
    expect(() => shiftMonth("2026-00", 1)).toThrow();
    expect(() => shiftMonth("2026-7", 1)).toThrow();
    expect(() => shiftMonth("Quatsch", 1)).toThrow();
    expect(() => shiftMonth("", 1)).toThrow();
  });
});

describe("monthLabel", () => {
  it("bildet 'YYYY-MM' auf deutschen Monatsnamen ab", () => {
    expect(monthLabel("2026-07")).toBe("Juli 2026");
    expect(monthLabel("2025-01")).toBe("Januar 2025");
    expect(monthLabel("2025-03")).toBe("März 2025");
    expect(monthLabel("2024-12")).toBe("Dezember 2024");
  });

  it("wirft bei ungültigem Input", () => {
    expect(() => monthLabel("2026-13")).toThrow();
    expect(() => monthLabel("Juli 2026")).toThrow();
  });
});

describe("monthName", () => {
  it("liefert nur den deutschen Monatsnamen ohne Jahr", () => {
    expect(monthName("2026-01")).toBe("Januar");
    expect(monthName("2026-03")).toBe("März");
    expect(monthName("2026-12")).toBe("Dezember");
  });

  it("wirft bei ungültigem Input", () => {
    expect(() => monthName("2026-13")).toThrow();
  });
});

describe("monthShortLabel", () => {
  it("bildet 'YYYY-MM' auf deutsches Kürzel mit zweistelligem Jahr ab", () => {
    expect(monthShortLabel("2026-07")).toBe("Jul 26");
    expect(monthShortLabel("2025-03")).toBe("Mär 25");
    expect(monthShortLabel("2025-12")).toBe("Dez 25");
    expect(monthShortLabel("2026-01")).toBe("Jan 26");
  });

  it("wirft bei ungültigem Input", () => {
    expect(() => monthShortLabel("2026-0")).toThrow();
    expect(() => monthShortLabel("Juli")).toThrow();
  });
});

describe("englische Monatsnamen (Phase 7)", () => {
  it("bildet 'YYYY-MM' auf englische Namen ab", () => {
    expect(monthLabel("2026-07", "en")).toBe("July 2026");
    expect(monthLabel("2025-03", "en")).toBe("March 2025");
    expect(monthLabel("2024-12", "en")).toBe("December 2024");
  });

  it("liefert den englischen Namen ohne Jahr", () => {
    expect(monthName("2026-01", "en")).toBe("January");
    expect(monthName("2026-05", "en")).toBe("May");
  });

  it("kürzt englisch mit zweistelligem Jahr", () => {
    expect(monthShortLabel("2025-03", "en")).toBe("Mar 25");
    expect(monthShortLabel("2025-12", "en")).toBe("Dec 25");
    expect(monthShortLabel("2026-05", "en")).toBe("May 26");
  });

  it("verwirft auch englisch den Tag ohne Zeitzonen-Mathematik", () => {
    expect(monthLabelFromDate("2027-06-30", "en")).toBe("June 2027");
    // The 1st must not slip into the previous month — string slicing cannot.
    expect(monthLabelFromDate("2026-03-01", "en")).toBe("March 2026");
    expect(monthLabelFromDate("Unfug", "en")).toBe("Unfug");
  });

  it("bleibt ohne Sprachangabe bei Deutsch", () => {
    expect(monthLabel("2026-07")).toBe(monthLabel("2026-07", "de"));
    expect(monthShortLabel("2025-03")).toBe("Mär 25");
  });

  it("hat in beiden Sprachen zwölf verschiedene Monatsnamen", () => {
    for (const lang of ["de", "en"] as const) {
      const names = Array.from({ length: 12 }, (_, i) =>
        monthName(`2026-${String(i + 1).padStart(2, "0")}`, lang),
      );
      expect(new Set(names).size, lang).toBe(12);
    }
  });
});

describe("lastMonths", () => {
  it("liefert die letzten n Monate aufsteigend, Ende inklusive", () => {
    expect(lastMonths("2026-07", 6)).toEqual([
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
    ]);
  });

  it("geht über die Jahresgrenze", () => {
    expect(lastMonths("2026-02", 6)).toEqual([
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  it("liefert bei count 1 nur den Endmonat", () => {
    expect(lastMonths("2026-07", 1)).toEqual(["2026-07"]);
  });

  it("wirft bei ungültigem Monat oder count < 1", () => {
    expect(() => lastMonths("2026-13", 6)).toThrow();
    expect(() => lastMonths("2026-07", 0)).toThrow();
    expect(() => lastMonths("2026-07", 1.5)).toThrow();
  });
});
