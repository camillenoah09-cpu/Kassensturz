/**
 * Bank-specific column mappings as plain config objects.
 * Adding support for a new bank = adding one object to PRESETS. No code changes.
 *
 * !!! ASSUMPTION — no real sample CSVs were available when these presets were
 * written. Header names for "Sparkasse (CAMT)" and "ING" are based on commonly
 * documented export formats and MUST be verified against a real (anonymized)
 * export before trusting them. See docs/decisions.md (2026-07-15).
 *
 * Column values are header names, not indices: the parser scans for the header
 * row (this also skips preamble lines some banks put above the header) and
 * resolves columns by name. Optional columns that are missing in the file are
 * treated as empty.
 */
export interface ColumnMapping {
  /** Header name of the booking date column (required). */
  bookingDate: string;
  /** Header name of the value date column (optional in the file). */
  valueDate?: string;
  /** Header name of the amount column (required). */
  amount: string;
  /** Header name of the counterparty column (optional in the file). */
  counterparty?: string;
  /** Header name of the purpose column (optional in the file). */
  purpose?: string;
}

export interface ImportPreset {
  id: string;
  label: string;
  delimiter: string;
  /** Only German day-first dates are supported for now. */
  dateFormat: "DD.MM.YYYY";
  columns: ColumnMapping;
}

export const PRESETS: ImportPreset[] = [
  {
    id: "sparkasse-camt",
    label: "Sparkasse (CAMT-Format)",
    delimiter: ";",
    dateFormat: "DD.MM.YYYY",
    columns: {
      bookingDate: "Buchungstag",
      valueDate: "Valutadatum",
      amount: "Betrag",
      counterparty: "Beguenstigter/Zahlungspflichtiger",
      purpose: "Verwendungszweck",
    },
  },
  {
    id: "ing",
    label: "ING",
    delimiter: ";",
    dateFormat: "DD.MM.YYYY",
    columns: {
      bookingDate: "Buchung",
      valueDate: "Valuta",
      amount: "Betrag",
      counterparty: "Auftraggeber/Empfänger",
      purpose: "Verwendungszweck",
    },
  },
  {
    id: "generic",
    label: "Generisch (Buchungstag;Wertstellung;Betrag;Empfänger;Verwendungszweck)",
    delimiter: ";",
    dateFormat: "DD.MM.YYYY",
    columns: {
      bookingDate: "Buchungstag",
      valueDate: "Wertstellung",
      amount: "Betrag",
      counterparty: "Empfänger",
      purpose: "Verwendungszweck",
    },
  },
];

export function getPreset(id: string): ImportPreset | undefined {
  return PRESETS.find((p) => p.id === id);
}
