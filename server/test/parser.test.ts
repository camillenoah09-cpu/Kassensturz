import { describe, expect, it } from "vitest";
import { parseBankCsv } from "../src/import/parser";
import { getPreset, type ImportPreset } from "../src/import/presets";
import { fixture } from "./helpers";

const generic = getPreset("generic") as ImportPreset;

describe("parseBankCsv (generic preset)", () => {
  it("parses a UTF-8-BOM file incl. quoted semicolon and quoted line break", () => {
    const { transactions, errors } = parseBankCsv(fixture("utf8-bom.csv"), generic);
    expect(errors).toEqual([]);
    expect(transactions).toHaveLength(2);
    expect(transactions[0]).toEqual({
      bookingDate: "2026-06-03",
      valueDate: "2026-06-03",
      amountCents: -999,
      counterparty: "Spotify AB",
      purpose: "Spotify Premium; Familienabo",
    });
    expect(transactions[1]?.amountCents).toBe(210000);
    expect(transactions[1]?.counterparty).toBe("Müller GmbH & Co. KG");
    expect(transactions[1]?.purpose).toContain("Überweisung");
  });

  it("parses an ISO-8859-1 file with umlauts intact", () => {
    const { transactions, errors } = parseBankCsv(fixture("iso-8859-1.csv"), generic);
    expect(errors).toEqual([]);
    expect(transactions).toHaveLength(2);
    expect(transactions[0]?.counterparty).toBe("Bäckerei Müller");
    expect(transactions[0]?.purpose).toBe("Brötchen fürs Büro");
    expect(transactions[0]?.amountCents).toBe(-4290);
    expect(transactions[1]?.counterparty).toBe("Städtische Bücherei");
  });

  it("parses thousands separators, including quoted amounts", () => {
    const { transactions, errors } = parseBankCsv(fixture("tausenderpunkte.csv"), generic);
    expect(errors).toEqual([]);
    expect(transactions.map((t) => t.amountCents)).toEqual([123456, -100000, 1234567890]);
  });

  it("parses negative amounts", () => {
    const { transactions, errors } = parseBankCsv(fixture("negative-betraege.csv"), generic);
    expect(errors).toEqual([]);
    expect(transactions.map((t) => t.amountCents)).toEqual([-1234, -99, -125000]);
  });

  it("collects broken rows as errors instead of crashing", () => {
    const { transactions, errors } = parseBankCsv(fixture("kaputte-zeilen.csv"), generic);
    expect(transactions).toHaveLength(2); // first and last good line survive
    expect(transactions[0]?.counterparty).toBe("Erste gute Zeile");
    expect(transactions[1]?.counterparty).toBe("Letzte gute Zeile");
    expect(errors).toHaveLength(3);
    expect(errors.map((e) => e.line)).toEqual([3, 4, 5]);
    expect(errors[0]?.message).toContain("Spaltenzahl");
    expect(errors[1]?.message).toContain("Datum");
    expect(errors[2]?.message).toContain("Betrag");
  });

  it("skips empty lines (LF, CRLF, whitespace-only, leading/trailing) without errors", () => {
    const { transactions, errors } = parseBankCsv(fixture("leere-zeilen.csv"), generic);
    expect(errors).toEqual([]);
    expect(transactions).toHaveLength(2);
    expect(transactions.map((t) => t.counterparty)).toEqual(["Kiosk am Markt", "Kantine"]);
  });

  it("reports wrong column counts in both directions (too few and too many)", () => {
    const { transactions, errors } = parseBankCsv(fixture("kaputte-spalten.csv"), generic);
    expect(transactions).toHaveLength(2); // the two good lines survive
    expect(errors).toHaveLength(2);
    expect(errors.map((e) => e.line)).toEqual([3, 4]);
    expect(errors.every((e) => e.message.includes("Spaltenzahl"))).toBe(true);
  });

  it("reports a missing header row instead of guessing", () => {
    const buf = new TextEncoder().encode("foo;bar\n1;2\n");
    const { headerFound, transactions, errors } = parseBankCsv(buf, generic);
    expect(headerFound).toBe(false);
    expect(transactions).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain("Kopfzeile nicht gefunden");
  });
});

describe("parseBankCsv (assumed bank presets)", () => {
  it("ING preset skips preamble lines above the header", () => {
    const ing = getPreset("ing") as ImportPreset;
    const csv =
      "Umsatzanzeige;Datei erstellt am: 15.07.2026\n" +
      "IBAN;DE00 1234 5678 9012 3456 78\n" +
      "\n" +
      "Buchung;Valuta;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung\n" +
      "14.07.2026;14.07.2026;REWE Markt GmbH;Lastschrift;Einkauf Danke;1.000,00;EUR;-54,32;EUR\n";
    const { transactions, errors } = parseBankCsv(new TextEncoder().encode(csv), ing);
    expect(errors).toEqual([]);
    expect(transactions).toEqual([
      {
        bookingDate: "2026-07-14",
        valueDate: "2026-07-14",
        amountCents: -5432,
        counterparty: "REWE Markt GmbH",
        purpose: "Einkauf Danke",
      },
    ]);
  });

  it("Sparkasse CAMT preset maps its columns", () => {
    const sparkasse = getPreset("sparkasse-camt") as ImportPreset;
    const csv =
      "Auftragskonto;Buchungstag;Valutadatum;Buchungstext;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Betrag;Waehrung\n" +
      "DE00;01.07.26;01.07.26;KARTENZAHLUNG;Miete Juli;Hausverwaltung Schmidt;-850,00;EUR\n";
    const { transactions, errors } = parseBankCsv(new TextEncoder().encode(csv), sparkasse);
    expect(errors).toEqual([]);
    expect(transactions[0]).toEqual({
      bookingDate: "2026-07-01", // 2-digit year expanded
      valueDate: "2026-07-01",
      amountCents: -85000,
      counterparty: "Hausverwaltung Schmidt",
      purpose: "Miete Juli",
    });
  });

  it("does not false-positive on a delimiter candidate that doesn't match", () => {
    // semicolon file, but a preset that only knows tab -> header not found
    const tabOnly: ImportPreset = {
      id: "tab-only",
      label: "Tab only",
      delimiters: ["\t"],
      dateFormat: "DD.MM.YYYY",
      columns: { bookingDate: "Buchungstag", amount: "Betrag" },
    };
    const { headerFound } = parseBankCsv(fixture("vr-bank.csv"), tabOnly);
    expect(headerFound).toBe(false);
  });

  it("columns the preset does not map at all stay optional and yield empty strings", () => {
    const minimal: ImportPreset = {
      id: "min",
      label: "Minimal",
      delimiters: [";"],
      dateFormat: "DD.MM.YYYY",
      columns: { bookingDate: "Datum", amount: "Betrag" },
    };
    const csv = "Datum;Betrag\n01.06.2026;-5,00\n";
    const { transactions, errors, partialHeader } = parseBankCsv(
      new TextEncoder().encode(csv),
      minimal
    );
    expect(partialHeader).toBeNull();
    expect(errors).toEqual([]);
    expect(transactions[0]).toEqual({
      bookingDate: "2026-06-01",
      valueDate: null,
      amountCents: -500,
      counterparty: "",
      purpose: "",
    });
  });

  it("rejects a preset whose mapped column is missing from the header (partial match)", () => {
    const minimal: ImportPreset = {
      id: "min",
      label: "Minimal",
      delimiters: [";"],
      dateFormat: "DD.MM.YYYY",
      columns: { bookingDate: "Datum", amount: "Betrag", purpose: "Zweck" },
    };
    const csv = "Datum;Betrag\n01.06.2026;-5,00\n";
    const result = parseBankCsv(new TextEncoder().encode(csv), minimal);
    expect(result.headerFound).toBe(false);
    expect(result.transactions).toEqual([]);
    expect(result.partialHeader?.missingColumns).toEqual(["Zweck"]);
    expect(result.partialHeader?.message).toContain('passt nur teilweise zum Preset "Minimal"');
  });

  it("suggests fully matching presets when the wrong preset partially matches (VR file, Sparkasse preset)", () => {
    const sparkasse = getPreset("sparkasse-camt") as ImportPreset;
    const result = parseBankCsv(fixture("vr-bank.csv"), sparkasse);
    expect(result.headerFound).toBe(false);
    expect(result.partialHeader?.missingColumns).toEqual(["Beguenstigter/Zahlungspflichtiger"]);
    expect(result.partialHeader?.message).toContain("VR-Bank");
  });

  it("prefers the earliest header line across delimiter candidates", () => {
    // tab is listed first, but the semicolon header appears earlier in the
    // file — the smaller source line number must win, not candidate order
    const preset: ImportPreset = {
      id: "multi",
      label: "Multi",
      delimiters: ["\t", ";"],
      dateFormat: "DD.MM.YYYY",
      columns: { bookingDate: "Datum", amount: "Betrag" },
    };
    const csv = "Datum;Betrag\n01.06.2026;-5,00\nDatum\tBetrag\n02.06.2026\t-6,00\n";
    const { headerFound, transactions } = parseBankCsv(new TextEncoder().encode(csv), preset);
    expect(headerFound).toBe(true);
    expect(transactions[0]).toMatchObject({ bookingDate: "2026-06-01", amountCents: -500 });
  });
});

describe("parseBankCsv (VR-Bank preset — verified against Noah's real header)", () => {
  const vrBank = getPreset("vr-bank") as ImportPreset;

  it("finds the 18-column header and maps the five relevant columns (ISO-8859-1, semicolons)", () => {
    const { headerFound, transactions, errors } = parseBankCsv(fixture("vr-bank.csv"), vrBank);
    expect(headerFound).toBe(true);
    expect(errors).toEqual([]);
    expect(transactions).toHaveLength(4);
    // Gutschrift / credit-card top-up: positive amount
    expect(transactions[0]).toEqual({
      bookingDate: "2026-07-01",
      valueDate: "2026-07-01",
      amountCents: 50000,
      counterparty: "Noah Prevost",
      purpose: "Aufladung Kreditkarte Juli",
    });
    // Lastschrift with EMPTY Verwendungszweck but filled name (umlauts intact)
    expect(transactions[1]).toEqual({
      bookingDate: "2026-07-02",
      valueDate: "2026-07-03",
      amountCents: -2390,
      counterparty: "Café Übersee GmbH",
      purpose: "",
    });
    // thousands separator
    expect(transactions[2]?.amountCents).toBe(-104999);
    expect(transactions[2]?.purpose).toBe("Rechnung 4711 Küchenzeile");
    expect(transactions[3]?.counterparty).toBe("Bäckerei Grün");
  });

  it("parses the tab-separated Excel-copy variant to identical transactions", () => {
    const semicolon = parseBankCsv(fixture("vr-bank.csv"), vrBank);
    const tab = parseBankCsv(fixture("vr-bank-tab.csv"), vrBank);
    expect(tab.headerFound).toBe(true);
    expect(tab.errors).toEqual([]);
    expect(tab.transactions).toEqual(semicolon.transactions);
  });

  it("ignores the unmapped columns (IBANs, Saldo nach Buchung, Glaeubiger ID, ...)", () => {
    const { transactions } = parseBankCsv(fixture("vr-bank.csv"), vrBank);
    const flat = JSON.stringify(transactions);
    expect(flat).not.toContain("DE89370400440532013000"); // account IBAN
    expect(flat).not.toContain("1.276,49"); // Saldo nach Buchung
    expect(flat).not.toContain("DE98ZZZ"); // Glaeubiger ID
  });
});
