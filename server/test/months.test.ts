import { describe, expect, it } from "vitest";
import { isValidMonth, monthRange, monthSpan, shiftMonth } from "../src/lib/months";

describe("isValidMonth", () => {
  it("accepts YYYY-MM and rejects everything else", () => {
    expect(isValidMonth("2026-01")).toBe(true);
    expect(isValidMonth("2026-12")).toBe(true);
    expect(isValidMonth("2026-00")).toBe(false);
    expect(isValidMonth("2026-13")).toBe(false);
    expect(isValidMonth("2026-1")).toBe(false);
    expect(isValidMonth("07.2026")).toBe(false);
    expect(isValidMonth("2026-07-01")).toBe(false);
    expect(isValidMonth("")).toBe(false);
  });
});

describe("shiftMonth", () => {
  it("shifts within a year", () => {
    expect(shiftMonth("2026-03", 2)).toBe("2026-05");
    expect(shiftMonth("2026-03", -2)).toBe("2026-01");
    expect(shiftMonth("2026-03", 0)).toBe("2026-03");
  });

  it("crosses year boundaries in both directions", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-06", 12)).toBe("2027-06");
    expect(shiftMonth("2026-06", -18)).toBe("2024-12");
  });

  it("throws instead of producing garbage for months before year 0", () => {
    expect(() => shiftMonth("0000-01", -1)).toThrow(/Jahr 0/);
    expect(shiftMonth("0000-02", -1)).toBe("0000-01"); // boundary itself is fine
  });
});

describe("monthSpan", () => {
  it("counts inclusive months", () => {
    expect(monthSpan("2026-07", "2026-07")).toBe(1);
    expect(monthSpan("2026-01", "2026-12")).toBe(12);
    expect(monthSpan("2024-01", "2026-12")).toBe(36);
    expect(monthSpan("2024-01", "2027-01")).toBe(37);
  });
});

describe("monthRange", () => {
  it("fills gaps across a year boundary", () => {
    expect(monthRange("2026-11", "2027-02")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });

  it("returns a single month for from === to", () => {
    expect(monthRange("2026-07", "2026-07")).toEqual(["2026-07"]);
  });
});
