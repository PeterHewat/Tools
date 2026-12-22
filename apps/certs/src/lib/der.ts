/**
 * A strict DER reader. It refuses what changes what the bytes mean (lengths past the end,
 * indefinite lengths, unreadable tags, times without a zone) and collects, as warnings, the small
 * departures from DER whose meaning is still clear (long-form lengths, needless leading bytes).
 */

import { formatCount, plural } from "@tools/ui";

export interface DerWarning {
  /** Offset of the value's first byte in the bytes read. */
  at: number;
  message: string;
}

/** Where reading failed: `at` is the offset of the byte that could not be read. */
export class DerError extends Error {
  constructor(
    message: string,
    readonly at: number
  ) {
    super(message);
  }
}

/** 0 universal, 1 application, 2 context-specific, 3 private. */
export type TagClass = 0 | 1 | 2 | 3;

export interface DerNode {
  /** All the bytes read; this node is `bytes.subarray(start, end)`. */
  readonly bytes: Uint8Array;
  readonly cls: TagClass;
  readonly tag: number;
  readonly constructed: boolean;
  readonly start: number;
  /** Length of the tag and length octets. */
  readonly header: number;
  readonly end: number;
  readonly children?: DerNode[];
}

export const TAG = {
  BOOLEAN: 1,
  INTEGER: 2,
  BIT_STRING: 3,
  OCTET_STRING: 4,
  NULL: 5,
  OID: 6,
  UTF8String: 12,
  SEQUENCE: 16,
  SET: 17,
  UTCTime: 23,
  GeneralizedTime: 24,
} as const;

/** The value's bytes, without tag and length. */
export const valueOf = (node: DerNode): Uint8Array =>
  node.bytes.subarray(node.start + node.header, node.end);
/** The node's own bytes, tag and length included. */
export const encodingOf = (node: DerNode): Uint8Array => node.bytes.subarray(node.start, node.end);

/** Deeper than any certificate nests; past it, reading stops before the stack runs out. */
const MAX_DEPTH = 64;

function readNode(
  bytes: Uint8Array,
  at: number,
  limit: number,
  warnings: DerWarning[],
  depth = 0
): DerNode {
  const start = at;
  if (depth > MAX_DEPTH)
    throw new DerError(`value at byte ${formatCount(start)} is nested too deeply`, start);
  if (at >= limit) throw new DerError(`tag at byte ${formatCount(at)} cannot be read`, at);
  const first = bytes[at++]!;
  const cls = (first >> 6) as TagClass;
  const constructed = (first & 0x20) !== 0;
  let tag = first & 0x1f;
  if (tag === 0x1f) {
    tag = 0;
    for (;;) {
      if (at >= limit || tag > 0xffffff)
        throw new DerError(`tag at byte ${formatCount(start)} cannot be read`, start);
      const b = bytes[at++]!;
      tag = tag * 128 + (b & 0x7f);
      if (!(b & 0x80)) break;
    }
  }
  const lengthAt = at;
  if (at >= limit) throw new DerError(`length at byte ${formatCount(at)} cannot be read`, at);
  let length = bytes[at++]!;
  if (length === 0x80)
    throw new DerError(`indefinite length at byte ${formatCount(lengthAt)}`, lengthAt);
  if (length > 0x80) {
    const octets = length & 0x7f;
    if (octets > 6 || at + octets > limit)
      throw new DerError(`length at byte ${formatCount(lengthAt)} cannot be read`, lengthAt);
    length = 0;
    for (let i = 0; i < octets; i++) length = length * 256 + bytes[at++]!;
    if (bytes[lengthAt + 1] === 0 || length < 0x80)
      warnings.push({
        at: lengthAt,
        message: `length at byte ${formatCount(lengthAt)} is in a longer form than it needs`,
      });
  }
  const end = at + length;
  if (end > limit)
    throw new DerError(
      `length at byte ${formatCount(lengthAt)} runs past the end (${plural(bytes.length, "byte")})`,
      lengthAt
    );
  const header = at - start;
  if (!constructed) return { bytes, cls, tag, constructed, start, header, end };
  const children: DerNode[] = [];
  for (let next = at; next < end;) {
    const child = readNode(bytes, next, end, warnings, depth + 1);
    children.push(child);
    next = child.end;
  }
  return { bytes, cls, tag, constructed, start, header, end, children };
}

/** Reads the value at the start of `bytes`; `trailing` counts the bytes after it. */
export function parseDer(
  bytes: Uint8Array,
  warnings: DerWarning[]
): { node: DerNode; trailing: number } {
  const node = readNode(bytes, 0, bytes.length, warnings);
  return { node, trailing: bytes.length - node.end };
}

const NAMES: Record<number, string> = {
  1: "BOOLEAN",
  2: "INTEGER",
  3: "BIT STRING",
  4: "OCTET STRING",
  5: "NULL",
  6: "OBJECT IDENTIFIER",
  12: "UTF8String",
  16: "SEQUENCE",
  17: "SET",
  19: "PrintableString",
  22: "IA5String",
  23: "UTCTime",
  24: "GeneralizedTime",
};
/** What a node is, for messages and outlines: "SEQUENCE", "[0]", "[APPLICATION 3]". */
export function tagName(node: Pick<DerNode, "cls" | "tag">): string {
  if (node.cls === 0) return NAMES[node.tag] ?? STRING_KINDS[node.tag] ?? `UNIVERSAL ${node.tag}`;
  return node.cls === 2
    ? `[${node.tag}]`
    : `[${node.cls === 1 ? "APPLICATION" : "PRIVATE"} ${node.tag}]`;
}

/** Throws unless `node` is the universal (or given class) type expected. */
export function expect(
  node: DerNode | undefined,
  tag: number,
  what: string,
  at: number,
  cls: TagClass = 0
): DerNode {
  if (!node || node.cls !== cls || node.tag !== tag)
    throw new DerError(
      `expected ${what} at byte ${formatCount(node?.start ?? at)}`,
      node?.start ?? at
    );
  // A universal SEQUENCE or SET is always constructed, and any other universal type never is
  // in DER: a constructed string is BER.
  if (cls === 0 && node.constructed !== (tag === TAG.SEQUENCE || tag === TAG.SET))
    throw new DerError(
      `${tagName(node)} at byte ${formatCount(node.start)} is ${node.constructed ? "constructed" : "not constructed"}`,
      node.start
    );
  return node;
}

/** A constructed node's children; throws a DerError for a primitive one. */
export function kids(node: DerNode): DerNode[] {
  if (!node.children)
    throw new DerError(
      `${tagName(node)} at byte ${formatCount(node.start)} is not constructed`,
      node.start
    );
  return node.children;
}

export interface DerInteger {
  value: bigint;
  /** The value's bytes as encoded, in hex. */
  hex: string;
  /** Octets encoded. */
  length: number;
}

export function readInteger(node: DerNode, warnings: DerWarning[]): DerInteger {
  expect(node, TAG.INTEGER, "an INTEGER", node.start);
  const value = valueOf(node);
  if (!value.length)
    throw new DerError(`empty INTEGER at byte ${formatCount(node.start)}`, node.start);
  if (
    value.length > 1 &&
    ((value[0] === 0 && value[1]! < 0x80) || (value[0] === 0xff && value[1]! >= 0x80))
  )
    warnings.push({
      at: node.start,
      message: `INTEGER at byte ${formatCount(node.start)} has a needless leading byte`,
    });
  let n = 0n;
  for (const b of value) n = (n << 8n) | BigInt(b);
  if (value[0]! & 0x80) n -= 1n << BigInt(value.length * 8);
  return { value: n, hex: hex(value), length: value.length };
}

/** A small INTEGER as a number (a version, a path length); a DerError past 2^31. */
export function smallInteger(node: DerNode, warnings: DerWarning[]): number {
  const { value } = readInteger(node, warnings);
  if (value > 0x7fffffffn || value < -0x80000000n)
    throw new DerError(`INTEGER at byte ${formatCount(node.start)} is too large here`, node.start);
  return Number(value);
}

export function readOid(node: DerNode): string {
  expect(node, TAG.OID, "an OBJECT IDENTIFIER", node.start);
  const value = valueOf(node);
  const bad = () =>
    new DerError(`OBJECT IDENTIFIER at byte ${formatCount(node.start)} cannot be read`, node.start);
  if (!value.length || value[value.length - 1]! & 0x80) throw bad();
  const arcs: bigint[] = [];
  let arc = 0n;
  let fresh = true;
  for (const b of value) {
    if (fresh && b === 0x80) throw bad();
    arc = (arc << 7n) | BigInt(b & 0x7f);
    fresh = !(b & 0x80);
    if (fresh) {
      arcs.push(arc);
      arc = 0n;
    }
  }
  const head = arcs[0]!;
  const [a, b] = head < 40n ? [0n, head] : head < 80n ? [1n, head - 40n] : [2n, head - 80n];
  return [a, b, ...arcs.slice(1)].join(".");
}

export function readBitString(node: DerNode): { bytes: Uint8Array; unused: number } {
  expect(node, TAG.BIT_STRING, "a BIT STRING", node.start);
  const value = valueOf(node);
  if (!value.length)
    throw new DerError(`empty BIT STRING at byte ${formatCount(node.start)}`, node.start);
  const unused = value[0]!;
  if (unused > 7 || (unused && value.length === 1))
    throw new DerError(
      `BIT STRING at byte ${formatCount(node.start)} has ${unused} unused bits`,
      node.start
    );
  return { bytes: value.slice(1), unused };
}

export function readBoolean(node: DerNode, warnings: DerWarning[]): boolean {
  expect(node, TAG.BOOLEAN, "a BOOLEAN", node.start);
  const value = valueOf(node);
  if (value.length !== 1)
    throw new DerError(`BOOLEAN at byte ${formatCount(node.start)} is not one byte`, node.start);
  if (value[0] !== 0 && value[0] !== 0xff)
    warnings.push({
      at: node.start,
      message: `BOOLEAN at byte ${formatCount(node.start)} is not FF for true`,
    });
  return value[0] !== 0;
}

const STRING_KINDS: Record<number, string> = {
  12: "UTF8String",
  18: "NumericString",
  19: "PrintableString",
  20: "TeletexString",
  22: "IA5String",
  26: "VisibleString",
  28: "UniversalString",
  30: "BMPString",
};
export const isStringTag = (node: DerNode): boolean => node.cls === 0 && node.tag in STRING_KINDS;

export interface DerString {
  text: string;
  kind: string;
  /** How it was read, when that is a guess (TeletexString as Latin-1). */
  note?: string;
}

export function readString(node: DerNode): DerString {
  const kind = node.cls === 0 ? STRING_KINDS[node.tag] : undefined;
  if (!kind || node.constructed)
    throw new DerError(`expected a string at byte ${formatCount(node.start)}`, node.start);
  const value = valueOf(node);
  const invalid = (why: string) =>
    new DerError(`${kind} at byte ${formatCount(node.start)} ${why}`, node.start);
  if (node.tag === 12)
    try {
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(value), kind };
    } catch {
      throw invalid("is not valid UTF-8");
    }
  if (node.tag === 30 || node.tag === 28) {
    const width = node.tag === 30 ? 2 : 4;
    if (value.length % width) throw invalid("has a partial character");
    let text = "";
    for (let i = 0; i < value.length; i += width) {
      let point = 0;
      for (let j = 0; j < width; j++) point = point * 256 + value[i + j]!;
      if (point > 0x10ffff) throw invalid("has a character past U+10FFFF");
      text += String.fromCodePoint(point);
    }
    if (!text.isWellFormed()) throw invalid("has an unpaired surrogate");
    return { text, kind };
  }
  const text = String.fromCharCode(...value);
  if (node.tag === 20) return { text, kind, note: "TeletexString read as Latin-1" };
  return { text, kind };
}

export interface DerTime {
  /** Milliseconds since the epoch, UTC. */
  ms: number;
  kind: "UTCTime" | "GeneralizedTime";
  /** As encoded. */
  text: string;
  /** `99991231235959Z`: RFC 5280 §4.1.2.5's "no well-defined expiration date". */
  noExpiry: boolean;
}

export function readTime(node: DerNode, warnings: DerWarning[]): DerTime {
  const utc = node.cls === 0 && node.tag === TAG.UTCTime;
  if (!utc) expect(node, TAG.GeneralizedTime, "a time", node.start);
  const kind = utc ? "UTCTime" : "GeneralizedTime";
  const text = String.fromCharCode(...valueOf(node));
  const fail = (why: string) =>
    new DerError(`${kind} at byte ${formatCount(node.start)} ${why}`, node.start);
  if (!text.endsWith("Z")) throw fail("does not end in Z");
  const match = utc
    ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(text)
    : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.(\d*[1-9]))?Z$/.exec(text);
  if (!match) throw fail("cannot be read");
  let year = Number(match[1]);
  if (utc) year += year < 50 ? 2000 : 1900;
  const [month, day, hour, minute] = [2, 3, 4, 5].map((i) => Number(match[i]));
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (utc && match[6] === undefined)
    warnings.push({
      at: node.start,
      message: `UTCTime at byte ${formatCount(node.start)} has no seconds (read as :00)`,
    });
  const date = new Date(Date.UTC(2000, month! - 1, day!, hour!, minute!, second));
  // Date.UTC reads years 0 to 99 as 1900 to 1999.
  date.setUTCFullYear(year, month! - 1, day!);
  const ms = date.getTime();
  const back = new Date(ms);
  if (
    month! < 1 ||
    month! > 12 ||
    back.getUTCDate() !== day ||
    hour! > 23 ||
    minute! > 59 ||
    second > 59
  )
    throw fail("is not a date");
  if (!utc && year < 2050)
    warnings.push({
      at: node.start,
      message: `GeneralizedTime at byte ${formatCount(node.start)} for a year before 2050`,
    });
  const fraction = !utc && match[7] ? Number("0." + match[7]) * 1000 : 0;
  return { ms: ms + fraction, kind, text, noExpiry: text === "99991231235959Z" };
}

export const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
/** `AB:CD:EF`. */
export const colonHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(":");

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
