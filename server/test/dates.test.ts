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

  it("rejects ISO input and garbage", () => {
    expect(() => parseGermanDate("2026-01-05")).toThrow();
    expect(() => parseGermanDate("")).toThrow();
    expect(() => parseGermanDate("gestern")).toThrow();
  });
});
