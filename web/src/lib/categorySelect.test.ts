import { describe, expect, it } from "vitest";
import {
  categoryIdFromSelectValue,
  selectValueFromCategoryId,
} from "./categorySelect";

describe("categoryIdFromSelectValue", () => {
  it("bildet die leere Option auf null ab (— keine — / zurück in die Queue)", () => {
    expect(categoryIdFromSelectValue("")).toBeNull();
  });

  it("bildet Options-Werte auf numerische Kategorie-IDs ab", () => {
    expect(categoryIdFromSelectValue("1")).toBe(1);
    expect(categoryIdFromSelectValue("42")).toBe(42);
  });
});

describe("selectValueFromCategoryId", () => {
  it("bildet null auf die leere Option ab", () => {
    expect(selectValueFromCategoryId(null)).toBe("");
  });

  it("bildet IDs auf Options-Werte ab", () => {
    expect(selectValueFromCategoryId(7)).toBe("7");
  });
});

describe("Roundtrip", () => {
  it("id → value → id bleibt stabil (inkl. null)", () => {
    for (const id of [null, 1, 12, 999]) {
      expect(categoryIdFromSelectValue(selectValueFromCategoryId(id))).toBe(id);
    }
  });
});
