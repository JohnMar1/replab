export interface CsvRecord {
  /** 1-based line number where the record starts. */
  line: number;
  fields: string[];
}

export type CsvParseOutcome =
  | { ok: true; records: CsvRecord[] }
  | { ok: false; error: string };

/**
 * RFC 4180-style CSV reader: quoted fields, escaped double quotes, embedded
 * commas/newlines and CRLF/LF/CR line endings. Blank lines are skipped.
 */
export function parseCsvRecords(input: string): CsvParseOutcome {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: CsvRecord[] = [];
  const maxRecords = 50_001;

  let i = 0;
  let line = 1;
  let recordLine = 1;
  let fields: string[] = [];
  let field = "";
  let fieldStarted = false;
  let inQuotes = false;
  let quoteClosed = false;

  const finishField = () => {
    fields.push(field);
    field = "";
    fieldStarted = false;
    quoteClosed = false;
  };

  while (i < text.length) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        quoteClosed = true;
        i += 1;
        continue;
      }
      if (ch === "\r") {
        if (text[i + 1] === "\n") {
          field += "\r\n";
          i += 2;
        } else {
          field += "\r";
          i += 1;
        }
        line += 1;
        continue;
      }
      if (ch === "\n") {
        field += "\n";
        line += 1;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"' && !fieldStarted && !quoteClosed) {
      inQuotes = true;
      fieldStarted = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      finishField();
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      const newlineLength = ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
      const isBlank = fields.length === 0 && field === "" && !fieldStarted && !quoteClosed;
      if (!isBlank) {
        finishField();
        records.push({ line: recordLine, fields });
        if (records.length >= maxRecords) {
          return { ok: false, error: `CSV file has too many rows (limit ${maxRecords - 1}).` };
        }
      }
      fields = [];
      i += newlineLength;
      line += 1;
      recordLine = line;
      continue;
    }
    if (quoteClosed) {
      return { ok: false, error: `Unexpected character after a closing quote on line ${line}.` };
    }
    field += ch;
    fieldStarted = true;
    i += 1;
  }

  if (inQuotes) {
    return { ok: false, error: `Unterminated quoted field starting on line ${recordLine}.` };
  }
  if (fieldStarted || field !== "" || fields.length > 0 || quoteClosed) {
    finishField();
    records.push({ line: recordLine, fields });
    if (records.length >= maxRecords) {
      return { ok: false, error: `CSV file has too many rows (limit ${maxRecords - 1}).` };
    }
  }

  return { ok: true, records };
}

/** Normalizes a CSV header cell into snake_case lowercase. */
export function normalizeCsvHeader(value: string): string {
  return value
    .trim()
    .replace(/^\ufeff/, "")
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}
