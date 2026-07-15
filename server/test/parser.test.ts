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

  it("optional columns missing in the file yield empty strings, not crashes", () => {
    const minimal: ImportPreset = {
      id: "min",
      label: "Minimal",
      delimiter: ";",
      dateFormat: "DD.MM.YYYY",
      columns: { bookingDate: "Datum", amount: "Betrag", purpose: "Zweck" },
    };
    const csv = "Datum;Betrag\n01.06.2026;-5,00\n";
    const { transactions, errors } = parseBankCsv(new TextEncoder().encode(csv), minimal);
    expect(errors).toEqual([]);
    expect(transactions[0]).toEqual({
      bookingDate: "2026-06-01",
      valueDate: null,
      amountCents: -500,
      counterparty: "",
      purpose: "",
    });
  });
});
