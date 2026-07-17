import { describe, expect, it } from "vitest";
import { monthsNeeded, projectedTargetMonth } from "./goalsMath";

/**
 * The client port must agree with server/src/lib/goals-math.ts to the cent,
 * otherwise the what-if display jumps on the next reload. Every expectation is
 * hand-computed; if one fails, the two implementations have drifted apart.
 *
 * Window semantics: INCLUSIVE of the current month (decision 2026-07-17).
 */

describe("monthsNeeded", () => {
  it("1.200 EUR bei 100 EUR/Monat: ceil(120000/10000) = 12 Zahlungen", () => {
    expect(monthsNeeded(120000, 0, 10000)).toBe(12);
  });

  it("rundet auf: 120000 bei 11000/Monat = ceil(10,9…) = 11", () => {
    // 11 * 11000 = 121000 >= 120000; 10 Monate ließen 10000 offen
    expect(monthsNeeded(120000, 0, 11000)).toBe(11);
    expect(monthsNeeded(100, 0, 3)).toBe(34); // ceil(100/3) = 34, nicht 33
  });

  it("zieht Gespartes ab: (120000 - 50000) / 10000 = 7", () => {
    expect(monthsNeeded(120000, 50000, 10000)).toBe(7);
  });

  it("gibt 0 zurück, wenn das Ziel erreicht oder überspart ist", () => {
    expect(monthsNeeded(120000, 120000, 10000)).toBe(0);
    expect(monthsNeeded(120000, 150000, 10000)).toBe(0);
  });

  it("gibt null bei Rate <= 0 zurück (erreicht das Ziel nie)", () => {
    expect(monthsNeeded(120000, 0, 0)).toBeNull();
    expect(monthsNeeded(120000, 0, -500)).toBeNull();
  });

  it("lässt 'bereits gespart' über 'Rate <= 0' gewinnen (Vorrang aus api.md)", () => {
    expect(monthsNeeded(120000, 120000, 0)).toBe(0);
  });

  it("bleibt bei 1-Cent-Resten exakt (Integer-ceil, keine Float-Drift)", () => {
    expect(monthsNeeded(120001, 120000, 1)).toBe(1);
    // klassische Float-Falle: 7000000001 / 3 = 2333333333,67 -> …34
    expect(monthsNeeded(7000000001, 0, 3)).toBe(2333333334);
  });
});

describe("projectedTargetMonth — offener aktueller Monat", () => {
  it("zählt den aktuellen Monat als erste Zahlung: N Zahlungen -> current + (N-1)", () => {
    // 12 Zahlungen ab Juli 2026: Juli ist die 1., Juni 2027 die 12.
    expect(projectedTargetMonth("2026-07", 12, false)).toBe("2027-06");
    expect(projectedTargetMonth("2026-07", 1, false)).toBe("2026-07");
    expect(projectedTargetMonth("2026-07", 6, false)).toBe("2026-12");
  });
});

describe("projectedTargetMonth — aktueller Monat bereits zugewiesen", () => {
  it("startet erst nächsten Monat: N Zahlungen -> current + N", () => {
    // Juli ist bezahlt, also ist August die 1. der 11 Zahlungen -> Juni 2027
    expect(projectedTargetMonth("2026-07", 11, true)).toBe("2027-06");
    expect(projectedTargetMonth("2026-07", 1, true)).toBe("2026-08");
  });
});

describe("projectedTargetMonth — Sonderfälle", () => {
  it("projiziert ein erreichtes Ziel (0 Zahlungen) auf den aktuellen Monat", () => {
    // ohne die 0-Sonderbehandlung zeigte current + (0-1) in den Vormonat
    expect(projectedTargetMonth("2026-07", 0, false)).toBe("2026-07");
    expect(projectedTargetMonth("2026-07", 0, true)).toBe("2026-07");
  });

  it("reicht null durch, kettet also direkt an monthsNeeded", () => {
    expect(projectedTargetMonth("2026-07", monthsNeeded(120000, 0, 0), false)).toBeNull();
  });

  it("überschreitet Jahresgrenzen ohne Sonderfall", () => {
    expect(projectedTargetMonth("2026-12", 2, false)).toBe("2027-01");
    expect(projectedTargetMonth("2026-12", 2, true)).toBe("2027-02");
  });
});

describe("Rundreise: die Server-Rate ergibt im Was-wäre-wenn wieder den Zielmonat", () => {
  it("Gate-Fall (a): frisches Ziel 1.200 EUR, Juli 2026 -> Juni 2027", () => {
    // Fenster Juli…Juni = 12 offene Monate, Server-Rate = 120000/12 = 10000.
    // Tippt Noah diese 100,00 € ins Was-wäre-wenn, muss exakt der Zielmonat
    // herauskommen — sonst widersprechen sich zwei Zahlen auf demselben Screen.
    const needed = monthsNeeded(120000, 0, 10000);
    expect(needed).toBe(12);
    expect(projectedTargetMonth("2026-07", needed, false)).toBe("2027-06");
  });

  it("Gate-Fall (b): nach der Juli-Zuweisung von 100,00 € bleibt der Zielmonat stehen", () => {
    // saved 10000, Fenster = 11 (Juli raus), Server-Rate weiterhin 10000.
    // missing = 110000 -> 11 Zahlungen, Start August -> Juni 2027. Die Anzeige
    // darf durch das Zuweisen nicht springen.
    const needed = monthsNeeded(120000, 10000, 10000);
    expect(needed).toBe(11);
    expect(projectedTargetMonth("2026-07", needed, true)).toBe("2027-06");
  });

  it("eine um 1 Cent kleinere Rate braucht einen Monat länger", () => {
    // 9999 * 12 = 119988 -> 12 Cent zu wenig, also 13 Zahlungen
    const needed = monthsNeeded(120000, 0, 9999);
    expect(needed).toBe(13);
    expect(projectedTargetMonth("2026-07", needed, false)).toBe("2027-07");
  });
});
