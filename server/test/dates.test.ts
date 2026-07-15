import { describe, expect, it } from "vitest";
import { parseGermanDate } from "../src/lib/dates";

describe("parseGermanDate", () => {
  it("converts DD.MM.YYYY to ISO", () => {
    expect(parseGermanDate("01.02.2026")).toBe("2026-02-01");
    expect(parseGermanDate("31.12.2025")).toBe("2025-12-31");
  });

  it("pads single-digit day/month", () => {
    expect(parseGermanDate("1.2.2026")).toBe("2026-02-01");
  });

  it("expands 2-digit years to 20xx (documented assumption)", () => {
    expect(parseGermanDate("05.01.26")).toBe("2026-01-05");
  });

  it("trims whitespace", () => {
    expect(parseGermanDate(" 15.03.2026 ")).toBe("2026-03-15");
  });

  it("rejects invalid month/day", () => {
    expect(() => parseGermanDate("32.13.2026")).toThrow();
    expect(() => parseGermanDate("00.01.2026")).toThrow();
    expect(() => parseGermanDate("15.00.2026")).toThrow();
  });

  it("rejects calendar-impossible days per month", () => {
    expect(() => parseGermanDate("31.02.2026")).toThrow();
    expect(() => parseGermanDate("31.04.2026")).toThrow();
    expect(() => parseGermanDate("31.06.2026")).toThrow();
    expect(() => parseGermanDate("32.01.2026")).toThrow();
    expect(parseGermanDate("31.03.2026")).toBe("2026-03-31");
    expect(parseGermanDate("30.04.2026")).toBe("2026-04-30");
  });

  it("applies leap-year arithmetic to Feb 29 without Date objects", () => {
    expect(parseGermanDate("29.02.2024")).toBe("2024-02-29"); // divisible by 4
    expect(() => parseGermanDate("29.02.2026")).toThrow(); // common year
    expect(() => parseGermanDate("30.02.2024")).toThrow(); // never valid
    expect(parseGermanDate("29.02.2000")).toBe("2000-02-29"); // divisible by 400
    expect(() => parseGermanDate("29.02.1900")).toThrow(); // divisible by 100, not 400
  });

  it("rejects ISO input and garbage", () => {
    expect(() => parseGermanDate("2026-01-05")).toThrow();
    expect(() => parseGermanDate("")).toThrow();
    expect(() => parseGermanDate("gestern")).toThrow();
  });
});
