import { describe, expect, it } from "vitest";
import { formatCents } from "./format";

// Intl setzt vor das €-Zeichen je nach ICU-Version ein Narrow No-Break Space
// (U+202F) oder No-Break Space (U+00A0). Für stabile Vergleiche normalisieren
// wir alle Space-Varianten auf ein normales Leerzeichen und ein evtl.
// typografisches Minus (U+2212) auf "-". Nur Whitespace/Minus-Darstellung wird
// normalisiert — Ziffern, Trennzeichen und Symbol bleiben unangetastet.
function norm(s: string): string {
  return s.replace(/[\u202F\u00A0]/g, " ").replace(/\u2212/g, "-");
}

describe("formatCents", () => {
  it("formatiert 0 Cent", () => {
    expect(norm(formatCents(0))).toBe("0,00 €");
  });

  it("formatiert negative Cent-Beträge", () => {
    expect(norm(formatCents(-4599))).toBe("-45,99 €");
  });

  it("formatiert -1 Cent ohne Rundungsverlust", () => {
    expect(norm(formatCents(-1))).toBe("-0,01 €");
  });

  it("setzt Tausendertrennzeichen bei großen Beträgen", () => {
    expect(norm(formatCents(123456789))).toBe("1.234.567,89 €");
  });

  it("nutzt das deutsche €-Format (Komma als Dezimaltrenner, € hinten)", () => {
    const out = formatCents(1234);
    // Muster statt handgetippter Erwartung: "12,34" + Whitespace + "€",
    // wobei \s auch U+202F und U+00A0 abdeckt.
    expect(out).toMatch(/^12,34\s€$/);
  });
});
