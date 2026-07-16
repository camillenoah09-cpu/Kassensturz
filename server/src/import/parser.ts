import { decodeCsvBuffer } from "../lib/encoding";
import { parseCsvRows } from "../lib/csv";
import { parseGermanAmount } from "../lib/money";
import { parseGermanDate } from "../lib/dates";
import { PRESETS, type ImportPreset } from "./presets";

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
  /** false = the preset's header columns were not (or only partially) found. */
  headerFound: boolean;
  /**
   * Set when the header row WAS located (bookingDate + amount matched) but at
   * least one other preset-mapped column is missing — i.e. the wrong preset was
   * chosen for a file that superficially looks right. The caller must reject
   * the import instead of silently importing with empty fields (empty
   * counterparty would poison the dedup hash and make rules never match).
   */
  partialHeader: { missingColumns: string[]; message: string } | null;
  transactions: ParsedTransaction[];
  errors: ParseRowError[];
}

/** All preset-mapped header names (only the ones the preset actually sets). */
function mappedColumns(preset: ImportPreset): string[] {
  return Object.values(preset.columns).filter((name): name is string => name !== undefined);
}

/**
 * Parse a raw CSV buffer with a bank preset.
 *
 * - Encoding detection (BOM: UTF-8/UTF-16 / UTF-8 / ISO-8859-1) happens here.
 * - The header row is located by scanning for a row that contains the
 *   preset's bookingDate and amount header names. Everything above it
 *   (bank preamble, blank lines) is skipped. ALL delimiter candidates are
 *   tried; the one whose tokenization finds the header row on the EARLIEST
 *   source line wins (ties go to the earlier candidate in the preset's
 *   priority order). This covers semicolon exports as well as tab-separated
 *   Excel copies of the same format.
 * - After the header is found, ALL preset-mapped columns (also
 *   counterparty/purpose/valueDate, if set in the preset) must exist in it —
 *   otherwise the result is a partialHeader rejection, not a silent partial
 *   import. Columns that the preset does not map at all stay optional and
 *   yield empty values.
 * - Broken rows (wrong column count, unparseable date/amount) never crash
 *   the import: they are collected in errors[] with their line number.
 */
export function parseBankCsv(buffer: Uint8Array, preset: ImportPreset): ParseResult {
  const text = decodeCsvBuffer(buffer);
  const errors: ParseRowError[] = [];
  const transactions: ParsedTransaction[] = [];

  // Try every delimiter candidate and keep the one whose tokenization finds
  // the header row on the smallest source line number (a candidate that only
  // matches a stray line further down must not shadow the real header). A
  // wrong delimiter turns the header line into one big cell that never equals
  // a column name, so it cannot false-positive.
  const requiredHeaders = [preset.columns.bookingDate, preset.columns.amount];
  let rows: ReturnType<typeof parseCsvRows> | null = null;
  let headerRowIndex = -1;
  let headerLine = Number.POSITIVE_INFINITY;
  for (const delimiter of preset.delimiters) {
    const candidate = parseCsvRows(text, delimiter);
    const idx = candidate.findIndex((row) =>
      requiredHeaders.every((name) => row.cells.some((cell) => cell.trim() === name))
    );
    if (idx !== -1 && (candidate[idx] as (typeof candidate)[number]).line < headerLine) {
      rows = candidate;
      headerRowIndex = idx;
      headerLine = (candidate[idx] as (typeof candidate)[number]).line;
    }
  }
  if (rows === null) {
    return {
      headerFound: false,
      partialHeader: null,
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

  // Hard check: every column the preset maps must exist in the header. A
  // partial match means the wrong preset (e.g. Sparkasse preset on a VR file:
  // bookingDate + amount happen to match, counterparty doesn't) — importing
  // anyway would fill counterparty/purpose with "" everywhere.
  const missingColumns = mappedColumns(preset).filter((name) => !header.includes(name));
  if (missingColumns.length > 0) {
    const fullyMatching = PRESETS.filter(
      (p) => p.id !== preset.id && mappedColumns(p).every((name) => header.includes(name))
    );
    const missingList = missingColumns.map((c) => `"${c}"`).join(", ");
    const hint =
      fullyMatching.length > 0
        ? ` Vollständig zur Kopfzeile passen würde: ${fullyMatching
            .map((p) => `"${p.label}" (${p.id})`)
            .join(", ")}.`
        : " Passt eventuell ein anderes Preset?";
    const message =
      `Kopfzeile passt nur teilweise zum Preset "${preset.label}" — ` +
      `Spalte ${missingList} fehlt.${hint}`;
    return {
      headerFound: false,
      partialHeader: { missingColumns, message },
      transactions,
      errors: [{ line: headerRow.line, message }],
    };
  }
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

  return { headerFound: true, partialHeader: null, transactions, errors };
}
