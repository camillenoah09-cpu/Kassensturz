/**
 * Bank-specific column mappings as plain config objects.
 * Adding support for a new bank = adding one object to PRESETS. No code changes.
 *
 * !!! ASSUMPTION — no real sample CSVs were available when the "Sparkasse
 * (CAMT)" and "ING" presets were written. Their header names are based on
 * commonly documented export formats and MUST be verified against a real
 * (anonymized) export before trusting them. See docs/decisions.md (2026-07-15).
 * "vr-bank" is different: its header was verified against the real header of
 * Noah's credit-card export (2026-07-16).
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
  /**
   * Delimiter candidates, tried in order during the header scan: the first
   * candidate whose tokenization contains the header row wins. Multiple
   * candidates cover real-world variants of the same format, e.g. the bank's
   * semicolon export vs. a tab-separated copy out of Excel. A wrong candidate
   * cannot false-positive: it tokenizes the header line into one big cell,
   * which never equals the required column names.
   */
  delimiters: string[];
  /** Only German day-first dates are supported for now. */
  dateFormat: "DD.MM.YYYY";
  columns: ColumnMapping;
}

export const PRESETS: ImportPreset[] = [
  {
    id: "sparkasse-camt",
    label: "Sparkasse (CAMT-Format)",
    delimiters: [";"],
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
    delimiters: [";"],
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
    // VERIFIED against the real header of Noah's VR-Bank credit-card export
    // (2026-07-16) — unlike the assumed presets above. The export has 18
    // columns; everything not mapped here (account IBAN/BIC, Buchungstext,
    // Saldo nach Buchung, Glaeubiger ID, ...) is intentionally ignored.
    // Tab candidate: the header arrived as an Excel copy (tab-separated),
    // the bank's own download is semicolon-separated.
    id: "vr-bank",
    label: "VR-Bank / Volksbank (Umsatz-Export)",
    delimiters: [";", "\t"],
    dateFormat: "DD.MM.YYYY",
    columns: {
      bookingDate: "Buchungstag",
      valueDate: "Valutadatum",
      amount: "Betrag",
      counterparty: "Name Zahlungsbeteiligter",
      purpose: "Verwendungszweck",
    },
  },
  {
    id: "generic",
    label: "Generisch (Buchungstag;Wertstellung;Betrag;Empfänger;Verwendungszweck)",
    delimiters: [";"],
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
