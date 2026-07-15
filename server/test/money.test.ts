import { describe, expect, it } from "vitest";
import { parseGermanAmount } from "../src/lib/money";

describe("parseGermanAmount", () => {
  it("parses simple decimal comma", () => {
    expect(parseGermanAmount("12,34")).toBe(1234);
  });

  it("parses negative amounts", () => {
    expect(parseGermanAmount("-12,34")).toBe(-1234);
    expect(parseGermanAmount("-0,99")).toBe(-99);
  });

  it("parses explicit plus sign", () => {
    expect(parseGermanAmount("+7,50")).toBe(750);
  });

  it("parses thousands separators", () => {
    expect(parseGermanAmount("1.234,56")).toBe(123456);
    expect(parseGermanAmount("-1.000,00")).toBe(-100000);
    expect(parseGermanAmount("12.345.678,90")).toBe(1234567890);
  });

  it("parses amounts without decimals as full euros", () => {
    expect(parseGermanAmount("1234")).toBe(123400);
    expect(parseGermanAmount("-5")).toBe(-500);
  });

  it("pads single decimal digit", () => {
    expect(parseGermanAmount("0,5")).toBe(50);
    expect(parseGermanAmount("-3,1")).toBe(-310);
  });

  it("handles zero", () => {
    expect(parseGermanAmount("0,00")).toBe(0);
  });

  it("trims surrounding whitespace", () => {
    expect(parseGermanAmount("  -42,90 ")).toBe(-4290);
  });

  it("rejects dot-decimal (ambiguous US format)", () => {
    expect(() => parseGermanAmount("12.34")).toThrow();
  });

  it("rejects malformed grouping", () => {
    expect(() => parseGermanAmount("1.23,45")).toThrow();
    expect(() => parseGermanAmount("1.2345,00")).toThrow();
  });

  it("rejects garbage and empty strings", () => {
    expect(() => parseGermanAmount("abc")).toThrow();
    expect(() => parseGermanAmount("")).toThrow();
    expect(() => parseGermanAmount("12,345")).toThrow(); // 3 decimal digits
    expect(() => parseGermanAmount("--5,00")).toThrow();
  });
});
