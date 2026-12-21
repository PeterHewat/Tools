/**
 * CSV into JSON: the other way from the CSV view.
 *
 * RFC 4180 as spreadsheets write it — fields in double quotes may hold the separator, line
 * breaks and doubled quotes — with the separator found rather than assumed (comma, semicolon,
 * tab or bar: a European spreadsheet writes semicolons). The first row names the columns; each
 * row after it becomes an object. Cells that read as JSON numbers, true, false or null become
 * those; everything else, empty cells included, stays a string, so nothing is lost.
 */

export type Separator = "," | ";" | "\t" | "|";
const SEPARATORS: readonly Separator[] = [",", ";", "\t", "|"];

/** A JSON number, as written; a leading zero ("007") is not one, and stays text. */
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** The separator of the first line: the candidate it holds most of, outside quotes. */
export function detectSeparator(text: string): Separator {
  const counts = new Map<Separator, number>(SEPARATORS.map((s) => [s, 0]));
  const count = (line: Iterable<string>, quotes: boolean): boolean => {
    for (const s of SEPARATORS) counts.set(s, 0);
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = quotes && !quoted;
      else if (!quoted && (ch === "\n" || ch === "\r")) break;
      else if (!quoted && counts.has(ch as Separator)) {
        counts.set(ch as Separator, counts.get(ch as Separator)! + 1);
      }
    }
    return !quoted;
  };
  // A quote never closed is text (see `parseCsv`).
  if (!count(text, true)) count(text, false);
  let best: Separator = ",";
  for (const s of SEPARATORS) if (counts.get(s)! > counts.get(best)!) best = s;
  return best;
}

/**
 * The rows of a CSV text, each a list of fields. A last empty line is not a row. A quote that
 * opens a field and is never closed (`"hello`, an inch sign) is text, not the start of a field
 * holding everything after it.
 */
export function parseCsv(text: string, sep: Separator = detectSeparator(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  /** Where the quoted field being read opened. */
  let opened = 0;
  let k = text.charCodeAt(0) === 0xfeff ? 1 : 0; // a byte-order mark is not part of the header
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
  };
  for (; k <= text.length; k++) {
    if (k === text.length) {
      if (!quoted) break;
      // Never closed: read again from its quote, as text.
      k = opened;
      field = '"';
      quoted = false;
      continue;
    }
    const ch = text[k];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[k + 1] === '"') {
        field += '"';
        k++;
      } else quoted = false;
    } else if (ch === '"' && field === "") {
      quoted = true;
      opened = k;
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[k + 1] === "\n") k++;
      endRow();
    } else field += ch;
  }
  if (field !== "" || row.length) endRow();
  return rows;
}

/** One cell as JSON: a number, true, false or null as written, else a string. */
function cellJson(cell: string): string {
  if (NUMBER.test(cell) || cell === "true" || cell === "false" || cell === "null") return cell;
  return JSON.stringify(cell);
}

/**
 * Column names from the header: blanks named by position, repeats numbered, passing over a number
 * another column already has (`a,a,a_2` gives a, a_3, a_2).
 */
export function columnNames(header: readonly string[], width: number): string[] {
  const bases = Array.from({ length: width }, (_, c) => header[c]?.trim() || `column${c + 1}`);
  const taken = new Set(bases);
  const seen = new Map<string, number>();
  return bases.map((base) => {
    let n = (seen.get(base) ?? 0) + 1;
    let name = base;
    if (n > 1) {
      while (taken.has((name = `${base}_${n}`))) n++;
      taken.add(name);
    }
    seen.set(base, n);
    return name;
  });
}

/**
 * The CSV as the text of a JSON array of objects, one per row, laid out with `indent`; null when
 * it is not a table: one line only, or a single column (then it is just lines of text, and the
 * separator was a guess).
 */
export function csvToJson(text: string, indent: number | "\t" = 2): string | null {
  const separator = detectSeparator(text);
  const rows = parseCsv(text, separator).filter((r) => r.length > 1 || r[0] !== "");
  if (rows.length < 2) return null;
  // Not Math.max(...): a browser's stack does not hold a hundred thousand arguments.
  const width = rows.reduce((most, r) => Math.max(most, r.length), 0);
  if (width < 2) return null;
  const names = columnNames(rows[0], width);
  const pad = typeof indent === "number" ? " ".repeat(indent) : indent;
  const objects = rows.slice(1).map((r) => {
    const members = names.map((name, c) => `${JSON.stringify(name)}: ${cellJson(r[c] ?? "")}`);
    return `${pad}{ ${members.join(", ")} }`;
  });
  return `[\n${objects.join(",\n")}\n]`;
}

/** Text that looks like a CSV table rather than broken JSON, for offering the conversion. */
export function looksLikeCsv(text: string): boolean {
  const head = text.trimStart()[0];
  if (head === "{" || head === "[") return false;
  return csvToJson(text.slice(0, 20_000)) !== null;
}
