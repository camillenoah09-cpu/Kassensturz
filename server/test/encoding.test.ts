import { describe, expect, it } from "vitest";
import { decodeCsvBuffer } from "../src/lib/encoding";
import { fixture } from "./helpers";

describe("decodeCsvBuffer", () => {
  it("strips a UTF-8 BOM", () => {
    const text = decodeCsvBuffer(fixture("utf8-bom.csv"));
    expect(text.startsWith("Buchungstag;")).toBe(true); // no BOM char left over
    expect(text).toContain("Müller GmbH");
  });

  it("decodes plain UTF-8", () => {
    const buf = new TextEncoder().encode("Empfänger;Größe;Weiß");
    expect(decodeCsvBuffer(buf)).toBe("Empfänger;Größe;Weiß");
  });

  it("decodes UTF-16LE with BOM (Excel 'Unicode Text' copies)", () => {
    const text = "Datum;Betrag\n01.06.2026;-5,00\nBäckerei Müller";
    const bytes = Buffer.from("\ufeff" + text, "utf16le");
    expect(decodeCsvBuffer(new Uint8Array(bytes))).toBe(text);
  });

  it("decodes UTF-16BE with BOM", () => {
    const text = "Datum;Betrag\nÜberweisung";
    const bytes = Buffer.from("\ufeff" + text, "utf16le");
    bytes.swap16();
    expect(decodeCsvBuffer(new Uint8Array(bytes))).toBe(text);
  });

  it("falls back to ISO-8859-1 for real Latin-1 bytes", () => {
    const text = decodeCsvBuffer(fixture("iso-8859-1.csv"));
    expect(text).toContain("Empfänger");
    expect(text).toContain("Bäckerei Müller");
    expect(text).toContain("Brötchen fürs Büro");
  });

  it("decodes a hand-built Latin-1 buffer (ä = 0xE4)", () => {
    const buf = new Uint8Array([0x42, 0xe4, 0x72]); // "Bär"
    expect(decodeCsvBuffer(buf)).toBe("Bär");
  });
});
