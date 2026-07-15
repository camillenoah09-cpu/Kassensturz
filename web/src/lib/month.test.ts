import { describe, expect, it } from "vitest";
import { monthLabel, shiftMonth } from "./month";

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
