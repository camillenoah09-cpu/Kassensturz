/**
 * Minimal CSV tokenizer for semicolon-separated German bank exports.
 *
 * Handles:
 * - configurable delimiter (default ";")
 * - quoted fields ("..."), including delimiter and newlines inside quotes
 * - escaped quotes ("" inside a quoted field)
 * - CRLF, LF and lone CR line endings
 * - completely empty lines (dropped)
 *
 * Keeps the original 1-based line number per row for error reporting.
 */
export interface CsvRow {
  /** 1-based line number where the row starts in the source text. */
  line: number;
  cells: string[];
}

export function parseCsvRows(text: string, delimiter = ";"): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let rowStartLine = 1;

  const endField = () => {
    cells.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    const isEmptyLine = cells.length === 1 && (cells[0] as string).trim() === "";
    if (!isEmptyLine) {
      rows.push({ line: rowStartLine, cells });
    }
    cells = [];
    rowStartLine = line;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === "\n") {
      line++;
      endRow();
    } else if (ch === "\r") {
      if (text[i + 1] !== "\n") {
        // lone \r acts as a line ending; \r\n is handled by the upcoming \n
        line++;
        endRow();
      }
    } else {
      field += ch;
    }
  }
  // flush trailing row without final newline
  if (field !== "" || cells.length > 0) {
    endRow();
  }
  return rows;
}
