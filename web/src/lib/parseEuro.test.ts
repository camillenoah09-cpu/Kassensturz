import { describe, expect, it } from "vitest";
import { formatCents, centsToInput } from "./format";
import { parseEuroToCents } from "./parseEuro";

/**
 * Money parsing is the one place where a wrong result is silent: a goal target
 * off by a factor of 100 still renders as a plausible amount. Every expectation
 * below is hand-computed.
 */

describe("parseEuroToCents — plain input", () => {
  it("liest ganze Euro als Cent", () => {
    expect(parseEuroToCents("1200")).toBe(120000);
    expect(parseEuroToCents("0")).toBe(0);
    expect(parseEuroToCents("7")).toBe(700);
  });

  it("akzeptiert Leerzeichen und das Euro-Zeichen", () => {
    expect(parseEuroToCents("  1200  ")).toBe(120000);
    expect(parseEuroToCents("1200 €")).toBe(120000);
    expect(parseEuroToCents("1.200,50 €")).toBe(120050);
    // non-breaking + narrow non-breaking space, as pasted from a formatted page
    expect(parseEuroToCents("1200 €")).toBe(120000);
    expect(parseEuroToCents("1200 €")).toBe(120000);
  });
});

describe("parseEuroToCents — deutsche Eingabe", () => {
  it("liest Komma als Dezimaltrenner", () => {
    expect(parseEuroToCents("1200,50")).toBe(120050);
    expect(parseEuroToCents("0,5")).toBe(50); // "5" ist ein Zehntel-Euro = 50 ct
    expect(parseEuroToCents("0,05")).toBe(5);
    expect(parseEuroToCents("109,10")).toBe(10910); // die Gate-Rate
  });

  it("liest Punkt als Tausendertrenner", () => {
    expect(parseEuroToCents("1.200")).toBe(120000);
    expect(parseEuroToCents("1.200,50")).toBe(120050);
    expect(parseEuroToCents("1.234.567,89")).toBe(123456789);
  });

  it("erlaubt eine führende Kommastelle ohne Euro-Teil", () => {
    expect(parseEuroToCents(",50")).toBe(50);
  });
});

describe("Rundreise centsToInput → parseEuroToCents (beide Sprachen)", () => {
  // The one place where the language switch could touch MONEY rather than just
  // text: a goal form prefilled in one language and submitted after switching
  // to the other. parseEuroToCents must read back its own prefill in BOTH
  // conventions, or an edited goal would silently change amount.
  const amounts = [0, 5, 50, 999, 1234, 10910, 120000, 120050, 123456789];

  it("liefert in beiden Sprachen exakt den Ausgangsbetrag zurück", () => {
    for (const cents of amounts) {
      expect(parseEuroToCents(centsToInput(cents, "de")), `de ${cents}`).toBe(cents);
      expect(parseEuroToCents(centsToInput(cents, "en")), `en ${cents}`).toBe(cents);
    }
  });

  it("liest die Schreibweise der jeweils anderen Sprache mit", () => {
    // Cross-reading is what makes the switch harmless: 1.200,00 and 1,200.00
    // are the same amount, whichever language produced the string.
    for (const cents of amounts) {
      const asGerman = centsToInput(cents, "de");
      const asEnglish = centsToInput(cents, "en");
      expect(parseEuroToCents(asGerman)).toBe(parseEuroToCents(asEnglish));
    }
  });
});

describe("parseEuroToCents — englische Eingabe", () => {
  it("liest Punkt als Dezimaltrenner, wenn 1–2 Stellen folgen", () => {
    expect(parseEuroToCents("1200.50")).toBe(120050);
    expect(parseEuroToCents("1200.5")).toBe(120050);
    expect(parseEuroToCents("0.05")).toBe(5);
  });

  it("liest Komma als Tausendertrenner, wenn 3 Stellen folgen", () => {
    expect(parseEuroToCents("1,200")).toBe(120000);
    expect(parseEuroToCents("1,200.50")).toBe(120050);
  });
});

describe("parseEuroToCents — Vorzeichen", () => {
  it("gibt das Vorzeichen zurück (Bereichsprüfung ist Sache des Aufrufers)", () => {
    expect(parseEuroToCents("-5")).toBe(-500);
    expect(parseEuroToCents("+5")).toBe(500);
    expect(parseEuroToCents("-1.200,50")).toBe(-120050);
  });

  it("faltet negative Null auf 0", () => {
    expect(Object.is(parseEuroToCents("-0"), 0)).toBe(true);
  });
});

describe("parseEuroToCents — ungültige Eingabe", () => {
  it("weist Leeres und Müll ab", () => {
    expect(parseEuroToCents("")).toBeNull();
    expect(parseEuroToCents("   ")).toBeNull();
    expect(parseEuroToCents("abc")).toBeNull();
    expect(parseEuroToCents("12abc")).toBeNull();
    expect(parseEuroToCents("1200,50 EUR")).toBeNull();
    expect(parseEuroToCents("-")).toBeNull();
    expect(parseEuroToCents(",")).toBeNull();
    expect(parseEuroToCents(",.")).toBeNull();
  });

  it("weist abgeschnittene Eingabe ab", () => {
    expect(parseEuroToCents("12,")).toBeNull();
    expect(parseEuroToCents("12.")).toBeNull();
  });

  it("weist mehr als zwei Nachkommastellen ab", () => {
    expect(parseEuroToCents("1,2345")).toBeNull();
    expect(parseEuroToCents("1.2345")).toBeNull();
  });

  it("weist denselben Trenner in Doppelrolle ab: 1.200.50", () => {
    // Punkt kann nicht gleichzeitig gruppieren und die Cent abtrennen
    expect(parseEuroToCents("1.200.50")).toBeNull();
  });

  it("weist gemischte Tausendertrenner ab: 1.234,567", () => {
    expect(parseEuroToCents("1.234,567")).toBeNull();
  });

  it("weist kaputte Gruppierung ab: 12.34.56", () => {
    expect(parseEuroToCents("12.34.56")).toBeNull();
  });

  it("weist Beträge jenseits des sicheren Integer-Bereichs ab", () => {
    expect(parseEuroToCents("99999999999999999999")).toBeNull();
  });
});

describe("parseEuroToCents ∘ centsToInput — Rundreise", () => {
  // The edit form prefills with centsToInput; re-submitting it unchanged must
  // not move a single cent.
  it("liest zurück, was das Formular vorbelegt", () => {
    for (const cents of [0, 1, 50, 10910, 120000, 120050, 123456789]) {
      expect(parseEuroToCents(centsToInput(cents))).toBe(cents);
    }
  });

  it("liest auch den vollen Anzeige-String inkl. €-Zeichen zurück", () => {
    for (const cents of [1, 10910, 120050, 123456789]) {
      expect(parseEuroToCents(formatCents(cents))).toBe(cents);
    }
  });
});
