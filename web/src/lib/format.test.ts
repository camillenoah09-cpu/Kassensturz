import { describe, expect, it } from "vitest";
import {
  amountClass,
  centsToInput,
  formatCents,
  formatCentsAxis,
  formatPercent,
  formatSavingsRate,
} from "./format";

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

  it("normalisiert negatives Null (negierte 0-Summe) zu 0,00 €", () => {
    expect(norm(formatCents(-0))).toBe("0,00 €");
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

describe("formatSavingsRate", () => {
  it("rundet die Verhältniszahl auf ganze Prozent", () => {
    expect(norm(formatSavingsRate(0.183))).toBe("18 %");
    expect(norm(formatSavingsRate(0.5))).toBe("50 %");
    expect(norm(formatSavingsRate(0.005))).toBe("1 %");
  });

  it("zeigt einen Gedankenstrich bei null (kein Einkommen)", () => {
    expect(formatSavingsRate(null)).toBe("—");
  });

  it("kann negativ sein (Monat im Minus)", () => {
    expect(norm(formatSavingsRate(-0.25))).toBe("-25 %");
  });
});

describe("centsToInput", () => {
  it("formatiert ohne €-Zeichen, immer mit zwei Nachkommastellen", () => {
    expect(norm(centsToInput(120000))).toBe("1.200,00");
    expect(norm(centsToInput(120050))).toBe("1.200,50");
    expect(norm(centsToInput(10910))).toBe("109,10");
    expect(norm(centsToInput(5))).toBe("0,05");
    expect(norm(centsToInput(0))).toBe("0,00");
  });

  it("normalisiert negatives Null", () => {
    expect(norm(centsToInput(-0))).toBe("0,00");
  });
});

describe("formatPercent", () => {
  it("rundet die Verhältniszahl auf ganze Prozent", () => {
    expect(norm(formatPercent(0.183))).toBe("18 %");
    expect(norm(formatPercent(0))).toBe("0 %");
  });

  it("zeigt Werte über 100 % (übersparte Sparziele)", () => {
    expect(norm(formatPercent(1.25))).toBe("125 %");
  });
});

describe("amountClass", () => {
  it("färbt nur nach Vorzeichen; null bleibt neutral", () => {
    expect(amountClass(-1)).toBe("neg");
    expect(amountClass(1)).toBe("pos");
    expect(amountClass(0)).toBe("");
  });
});

describe("formatCentsAxis", () => {
  it("zeigt Beträge unter 1000 € als volle Euro", () => {
    expect(norm(formatCentsAxis(0))).toBe("0 €");
    expect(norm(formatCentsAxis(50000))).toBe("500 €");
  });

  it("kürzt ab 1000 € auf 'T€' mit einer Nachkommastelle", () => {
    expect(norm(formatCentsAxis(123456))).toBe("1,2 T€");
    expect(norm(formatCentsAxis(100000))).toBe("1 T€");
    expect(norm(formatCentsAxis(250000))).toBe("2,5 T€");
  });

  it("behält das Vorzeichen bei negativen Beträgen", () => {
    expect(norm(formatCentsAxis(-250000))).toBe("-2,5 T€");
    expect(norm(formatCentsAxis(-50000))).toBe("-500 €");
  });
});

/* --- English display (phase 7) --------------------------------------------- */

describe("englische Formatierung", () => {
  it("formatiert Beträge im en-GB-Stil, weiterhin in Euro", () => {
    expect(norm(formatCents(123456789, "en"))).toBe("€1,234,567.89");
    expect(norm(formatCents(-4599, "en"))).toBe("-€45.99");
    expect(norm(formatCents(0, "en"))).toBe("€0.00");
  });

  it("faltet negatives Null auch im Englischen", () => {
    expect(norm(formatCents(-0, "en"))).toBe("€0.00");
    expect(norm(centsToInput(-0, "en"))).toBe("0.00");
  });

  it("nutzt im Englischen Punkt als Dezimal- und Komma als Tausendertrenner", () => {
    expect(norm(centsToInput(120000, "en"))).toBe("1,200.00");
    expect(norm(centsToInput(10910, "en"))).toBe("109.10");
    expect(norm(centsToInput(5, "en"))).toBe("0.05");
  });

  it("setzt das Währungszeichen der Achse vorn, das Minus davor", () => {
    expect(norm(formatCentsAxis(50000, "en"))).toBe("€500");
    expect(norm(formatCentsAxis(123456, "en"))).toBe("€1.2k");
    // Not "€-2.5k": the sign has to move outside the symbol.
    expect(norm(formatCentsAxis(-250000, "en"))).toBe("-€2.5k");
    expect(norm(formatCentsAxis(-50000, "en"))).toBe("-€500");
  });

  it("rundet Prozente unverändert, nur ohne schmales Leerzeichen", () => {
    expect(norm(formatPercent(0.183, "en"))).toBe("18%");
    expect(norm(formatSavingsRate(-0.25, "en"))).toBe("-25%");
    expect(formatSavingsRate(null, "en")).toBe("—");
  });

  it("bleibt ohne Sprachangabe bei Deutsch (Aufrufvertrag vor Phase 7)", () => {
    expect(norm(formatCents(1234))).toBe(norm(formatCents(1234, "de")));
    expect(norm(centsToInput(120000))).toBe("1.200,00");
  });
});
