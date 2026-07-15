import { decodeCsvBuffer } from "../lib/encoding";
import { parseCsvRows } from "../lib/csv";
import { parseGermanAmount } from "../lib/money";
import { parseGermanDate } from "../lib/dates";
import type { ImportPreset } from "./presets";

export interface ParsedTransaction {
  /** ISO-8601 "YYYY-MM-DD" */
  bookingDate: string;
  /** ISO-8601 "YYYY-MM-DD" or null */
  valueDate: string | null;
  /** Integer cents, negative = outflow */
  amountCents: number;
  counterparty: string;
  purpose: string;
}

export interface ParseRowError {
  line: number;
  message: string;
}

export interface ParseResult {
  /** false = the preset's required header columns were not found in the file. */
  headerFound: boolean;
  transactions: ParsedTransaction[];
  errors: ParseRowError[];
}

/**
 * Parse a raw CSV buffer with a bank preset.
 *
 * - Encoding detection (BOM / UTF-8 / ISO-8859-1) happens here.
 * - The header row is located by scanning for a row that contains the
 *   preset's bookingDate and amount header names. Everything above it
 *   (bank preamble, blank lines) is skipped.
 * - Optional columns (valueDate, counterparty, purpose) are resolved by
 *   header name if present, otherwise empty.
 * - Broken rows (wrong column count, unparseable date/amount) never crash
 *   the import: they are collected in errors[] with their line number.
 */
export function parseBankCsv(buffer: Uint8Array, preset: ImportPreset): ParseResult {
  const text = decodeCsvBuffer(buffer);
  const rows = parseCsvRows(text, preset.delimiter);
  const errors: ParseRowError[] = [];
  const transactions: ParsedTransaction[] = [];

  const requiredHeaders = [preset.columns.bookingDate, preset.columns.amount];
  const headerRowIndex = rows.findIndex((row) =>
    requiredHeaders.every((name) => row.cells.some((cell) => cell.trim() === name))
  );
  if (headerRowIndex === -1) {
    return {
      headerFound: false,
      transactions,
      errors: [
        {
          line: 0,
          message:
            `Kopfzeile nicht gefunden: erwarte Spalten "${preset.columns.bookingDate}" und ` +
            `"${preset.columns.amount}" (Preset "${preset.id}"). Falsches Preset oder unbekanntes Format?`,
        },
      ],
    };
  }

  const headerRow = rows[headerRowIndex] as (typeof rows)[number];
  const header = headerRow.cells.map((c) => c.trim());
  const columnIndex = (name: string | undefined): number =>
    name === undefined ? -1 : header.indexOf(name);

  const idxBookingDate = columnIndex(preset.columns.bookingDate);
  const idxValueDate = columnIndex(preset.columns.valueDate);
  const idxAmount = columnIndex(preset.columns.amount);
  const idxCounterparty = columnIndex(preset.columns.counterparty);
  const idxPurpose = columnIndex(preset.columns.purpose);

  for (const row of rows.slice(headerRowIndex + 1)) {
    if (row.cells.length !== header.length) {
      errors.push({
        line: row.line,
        message: `Falsche Spaltenzahl: ${row.cells.length} statt ${header.length}`,
      });
      continue;
    }
    const cell = (idx: number): string => (idx >= 0 ? ((row.cells[idx] as string) ?? "").trim() : "");
    try {
      const bookingDate = parseGermanDate(cell(idxBookingDate));
      const valueDateRaw = cell(idxValueDate);
      const valueDate = valueDateRaw === "" ? null : parseGermanDate(valueDateRaw);
      const amountCents = parseGermanAmount(cell(idxAmount));
      transactions.push({
        bookingDate,
        valueDate,
        amountCents,
        counterparty: cell(idxCounterparty),
        purpose: cell(idxPurpose),
      });
    } catch (err) {
      errors.push({ line: row.line, message: err instanceof Error ? err.message : String(err) });
    }
  }

  return { headerFound: true, transactions, errors };
}
