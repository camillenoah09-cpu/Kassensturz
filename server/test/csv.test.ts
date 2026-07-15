import { describe, expect, it } from "vitest";
import { parseCsvRows } from "../src/lib/csv";

describe("parseCsvRows", () => {
  it("splits semicolon-delimited rows", () => {
    const rows = parseCsvRows("a;b;c\nd;e;f\n");
    expect(rows.map((r) => r.cells)).toEqual([
      ["a", "b", "c"],
      ["d", "e", "f"],
    ]);
  });

  it("keeps semicolons inside quoted fields", () => {
    const rows = parseCsvRows('a;"b;mit;semikolons";c\n');
    expect(rows[0]?.cells).toEqual(["a", "b;mit;semikolons", "c"]);
  });

  it("keeps line breaks inside quoted fields and tracks line numbers", () => {
    const rows = parseCsvRows('a;"zeile1\nzeile2";c\nx;y;z\n');
    expect(rows[0]?.cells).toEqual(["a", "zeile1\nzeile2", "c"]);
    expect(rows[0]?.line).toBe(1);
    expect(rows[1]?.cells).toEqual(["x", "y", "z"]);
    expect(rows[1]?.line).toBe(3); // the quoted field consumed line 2
  });

  it("unescapes doubled quotes", () => {
    const rows = parseCsvRows('"er sagte ""hallo""";b\n');
    expect(rows[0]?.cells).toEqual(['er sagte "hallo"', "b"]);
  });

  it("handles CRLF line endings", () => {
    const rows = parseCsvRows("a;b\r\nc;d\r\n");
    expect(rows.map((r) => r.cells)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("drops completely empty lines", () => {
    const rows = parseCsvRows("a;b\n\n   \nc;d\n");
    expect(rows.map((r) => r.cells)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("keeps empty cells in otherwise non-empty rows", () => {
    const rows = parseCsvRows("a;;c\n");
    expect(rows[0]?.cells).toEqual(["a", "", "c"]);
  });

  it("flushes a trailing row without final newline", () => {
    const rows = parseCsvRows("a;b\nc;d");
    expect(rows).toHaveLength(2);
    expect(rows[1]?.cells).toEqual(["c", "d"]);
  });

  it("supports other delimiters", () => {
    const rows = parseCsvRows("a,b,c\n", ",");
    expect(rows[0]?.cells).toEqual(["a", "b", "c"]);
  });
});
