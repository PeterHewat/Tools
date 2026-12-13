/**
 * A strict bencode reader (BEP 3) that keeps where each value starts and ends, so a torrent's
 * infohash can be taken over the `info` value's bytes exactly as they are in the file.
 */

interface Span {
  /** Offset of the value's first byte. */
  start: number;
  /** Offset just past its last byte. */
  end: number;
}
export type BInt = Span & { type: "int"; value: number };
export type BBytes = Span & { type: "bytes"; value: Uint8Array };
export type BList = Span & { type: "list"; items: BValue[] };
export interface BEntry {
  /** The key's bytes as a binary string (one character a byte): compared and sorted as bytes. */
  key: string;
  value: BValue;
}
export type BDict = Span & { type: "dict"; entries: BEntry[] };
export type BValue = BInt | BBytes | BList | BDict;

export interface Decoded {
  root: BDict;
  /** Things that spoil the metadata but not the hash of the bytes: duplicate keys. */
  problems: string[];
  /** Things worth saying that change nothing: keys out of order, bytes after the root. */
  warnings: string[];
}

export const MAX_DEPTH = 64;

const D = 0x64; // d
const E = 0x65; // e
const I = 0x69; // i
const L = 0x6c; // l
const COLON = 0x3a;

/** A key's bytes as a binary string. */
export function binary(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192)
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

/** A binary string's bytes, for keys and values read as such. */
export const fromBinary = (text: string): Uint8Array =>
  Uint8Array.from(text, (c) => c.charCodeAt(0));

/** Reads a whole torrent file. Throws with a message naming the byte where it went wrong. */
export function decode(bytes: Uint8Array): Decoded {
  const problems: string[] = [];
  const warnings: string[] = [];
  let pos = 0;

  const ascii = (from: number, to: number) => binary(bytes.subarray(from, to));
  /** Dictionaries with keys out of order: said once, with a count, however many there are. */
  let unordered = 0;
  let firstUnordered = 0;
  const end = () => new Error(`Unexpected end of file at byte ${pos}.`);

  function int(key: string | undefined): BInt {
    const start = pos;
    const close = bytes.indexOf(E, pos + 1);
    if (close < 0) throw new Error(`Bad integer at byte ${start}.`);
    const digits = ascii(pos + 1, close);
    if (!/^(?:0|-?[1-9]\d*)$/.test(digits)) throw new Error(`Bad integer at byte ${start}.`);
    const value = Number(digits);
    if (!Number.isSafeInteger(value))
      throw new Error(
        key === undefined
          ? `The integer at byte ${start} is too large to read exactly.`
          : `${printable(key)} is too large to read exactly.`
      );
    pos = close + 1;
    return { type: "int", value, start, end: pos };
  }

  function string(): BBytes {
    const start = pos;
    const colon = bytes.indexOf(COLON, pos);
    const digits = colon < 0 ? "" : ascii(pos, colon);
    if (!/^(?:0|[1-9]\d*)$/.test(digits)) throw new Error(`Bad string length at byte ${start}.`);
    const length = Number(digits);
    if (colon + 1 + length > bytes.length)
      throw new Error(`String at byte ${start} runs past the end.`);
    pos = colon + 1 + length;
    return { type: "bytes", value: bytes.subarray(colon + 1, pos), start, end: pos };
  }

  function value(depth: number, key?: string): BValue {
    if (pos >= bytes.length) throw end();
    const byte = bytes[pos];
    if (byte === I) return int(key);
    if (byte >= 0x30 && byte <= 0x39) return string();
    if (byte !== L && byte !== D) throw new Error(`Expected a value at byte ${pos}.`);
    if (depth >= MAX_DEPTH) throw new Error(`Nested deeper than ${MAX_DEPTH} at byte ${pos}.`);
    const start = pos++;
    if (byte === L) {
      const items: BValue[] = [];
      while (pos < bytes.length && bytes[pos] !== E) items.push(value(depth + 1));
      if (pos >= bytes.length) throw end();
      pos++;
      return { type: "list", items, start, end: pos };
    }
    const entries: BEntry[] = [];
    const seen = new Set<string>();
    let previous: string | undefined;
    let ordered = true;
    while (pos < bytes.length && bytes[pos] !== E) {
      const at = pos;
      if (bytes[pos] < 0x30 || bytes[pos] > 0x39)
        throw new Error(`Dictionary key at byte ${at} is not a string.`);
      const name = binary(string().value);
      if (seen.has(name)) {
        // The first is the one shown; the metadata is spoilt either way.
        if (!problems.length) problems.push(`Duplicate key ${printable(name)} at byte ${at}.`);
      } else if (previous !== undefined && name < previous && ordered) {
        ordered = false;
        if (!unordered++) firstUnordered = at;
      }
      seen.add(name);
      previous = name;
      entries.push({ key: name, value: value(depth + 1, name) });
    }
    if (pos >= bytes.length) throw end();
    pos++;
    return { type: "dict", entries, start, end: pos };
  }

  if (bytes[0] !== D) throw new Error("Not a torrent: expected a dictionary at byte 0.");
  const root = value(0) as BDict;
  if (unordered)
    warnings.push(
      unordered === 1
        ? `Keys out of order at byte ${firstUnordered}; the infohash is unaffected.`
        : `Keys out of order in ${unordered.toLocaleString("en-US")} dictionaries, first at byte ${firstUnordered}; the infohash is unaffected.`
    );
  if (pos < bytes.length)
    warnings.push(`${bytes.length - pos} bytes after the end of the torrent were ignored.`);
  return { root, problems, warnings };
}

/** A key for a message: as text when it is printable ASCII, else in hex. */
function printable(key: string): string {
  return /^[\x20-\x7e]*$/.test(key)
    ? key
    : [...key].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
}

/** A dictionary's value for a key (the first, when a key is repeated). */
export function get(dict: BValue | undefined, key: string): BValue | undefined {
  if (dict?.type !== "dict") return undefined;
  return dict.entries.find((entry) => entry.key === key)?.value;
}
