import { fromUrl, textFromBytes, toHex, toUrl, utf8 } from "@tools/bytes";
import { toBase32 } from "./base32.js";
import { readBare, readUrn, readV1, readV2 } from "./infohash.js";
import type { Hashes } from "./infohash.js";

/** The fields as the page shows them: text, one item a line for the lists. */
export const FIELD_KEYS = [
  "v1",
  "v2",
  "name",
  "size",
  "trackers",
  "webSeeds",
  "peers",
  "selectOnly",
  "sources",
  "acceptable",
  "keywords",
  "other",
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];
export type Fields = Record<FieldKey, string>;

export const emptyFields = (): Fields =>
  Object.fromEntries(FIELD_KEYS.map((key) => [key, ""])) as Fields;

/** What a magnet link holds, checked: what the link is built from. */
export interface Magnet extends Hashes {
  name?: string;
  size?: number;
  trackers: string[];
  webSeeds: string[];
  sources: string[];
  acceptable: string[];
  peers: string[];
  keywords: string[];
  /** Normalised `so`, as written: `0,2,4-6`. */
  selectOnly?: string;
  /** Parameters the app does not know, as `key=value` exactly as read or typed. */
  other: string[];
}

export interface Prefs {
  /** Write the v1 infohash in Base32 rather than hex. */
  base32: boolean;
}

export interface ParsedInput {
  fields: Fields;
  /** What was read, for the input's note: "Magnet link · 3 trackers". */
  summary: string;
  /** Things worth saying that are not errors. */
  notes: string[];
}

const KNOWN = /^(xt|dn|xl|tr|ws|xs|as|x\.pe|kt|so)(?:\.\d+)?$/i;
type Known = "xt" | "dn" | "xl" | "tr" | "ws" | "xs" | "as" | "x.pe" | "kt" | "so";

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/** A known key's value: percent-decoded to bytes and read as strict UTF-8. */
function decodeValue(key: Known, raw: string): string {
  const value = key === "dn" || key === "kt" ? raw.replace(/\+/g, " ") : raw;
  let bytes: Uint8Array;
  try {
    bytes = fromUrl(value);
  } catch (error) {
    const bad = /%(?![\da-f]{2})/i.exec(value);
    if (!bad) throw new Error(`${key}: ${(error as Error).message}`, { cause: error });
    throw new Error(`Bad percent-encoding in ${key}: ${value.slice(bad.index, bad.index + 3)}`, {
      cause: error,
    });
  }
  let text: string;
  try {
    text = textFromBytes(bytes);
  } catch {
    throw new Error(`${key} is not valid UTF-8 after decoding.`);
  }
  // A field cannot keep a line break, and one in a list would split it: the link would change.
  if (hasControl(text)) throw new Error(`${key} holds a line break or another control character.`);
  return text;
}

/** Whether text holds a C0 control character or DEL. */
function hasControl(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Why typed text cannot go into the link as it is: a control character would not read back, and a
 * lone surrogate cannot be encoded. Undefined when it can.
 */
function textProblem(text: string): string | undefined {
  if (hasControl(text)) return "a tab or another control character.";
  if (!text.isWellFormed()) return "an unpaired UTF-16 surrogate.";
  return undefined;
}

/** Items in order with exact repeats dropped, and how many were. */
function unique(items: string[]): [string[], number] {
  const kept = [...new Set(items)];
  return [kept, items.length - kept.length];
}

/** Reads a magnet link into fields. Throws with the message to show when it cannot. */
export function parseMagnet(input: string): ParsedInput {
  let text = input.trim();
  if (!/^magnet:\?/i.test(text)) throw new Error("A magnet link starts magnet:?");
  const notes: string[] = [];
  if (/&amp;/i.test(text)) {
    text = text.replace(/&amp;/gi, "&");
    notes.push("Read each &amp; as &: the link was copied from a page's source.");
  }
  const hash = text.indexOf("#");
  if (hash >= 0) {
    text = text.slice(0, hash);
    notes.push("Text after # was dropped; a # in a value is written %23.");
  }
  const lists: Record<Known, string[]> = {
    xt: [],
    dn: [],
    xl: [],
    tr: [],
    ws: [],
    xs: [],
    as: [],
    "x.pe": [],
    kt: [],
    so: [],
  };
  const other: string[] = [];
  const otherUrns: string[] = [];
  let v1: Uint8Array | undefined;
  let v2: Uint8Array | undefined;
  let previous: { key: string; value: string } | undefined;
  const pieces = text.slice(8).split("&").filter(Boolean);
  for (const [index, piece] of pieces.entries()) {
    const equals = piece.indexOf("=");
    if (equals < 0) throw new Error(`Parameter ${index + 1} has no value.`);
    const rawKey = piece.slice(0, equals);
    const rawValue = piece.slice(equals + 1);
    const match = KNOWN.exec(rawKey);
    if (!match) {
      if (previous?.key === "tr" && previous.value.includes("?"))
        notes.push(`${rawKey}: a tracker URL with an unescaped & may have been split here.`);
      other.push(piece);
      previous = { key: rawKey, value: rawValue };
      continue;
    }
    const key = match[1].toLowerCase() as Known;
    const value = decodeValue(key, rawValue);
    previous = { key, value };
    if (key !== "xt") {
      lists[key].push(value);
      continue;
    }
    const read = readUrn(value);
    if (!read) {
      // Another kind of URN: kept as read, with the other parameters.
      other.push(piece);
      otherUrns.push(value.split(":").slice(0, 2).join(":"));
      continue;
    }
    if ("error" in read) throw new Error(read.error);
    if (read.hashes.v1) {
      if (v1 && toHex(v1) !== toHex(read.hashes.v1))
        throw new Error("Two different v1 infohashes; a magnet link names one torrent.");
      v1 = read.hashes.v1;
    }
    if (read.hashes.v2) {
      if (v2 && toHex(v2) !== toHex(read.hashes.v2))
        throw new Error("Two different v2 infohashes; a magnet link names one torrent.");
      v2 = read.hashes.v2;
    }
  }
  if (!v1 && !v2) {
    if (lists.xs.some((source) => /^urn:btpk:/i.test(source)))
      throw new Error(
        "Mutable torrents (BEP 46) are found through the DHT; this app reads fixed infohashes only."
      );
    throw new Error("No BitTorrent infohash in xt.");
  }
  if (v1 && v2)
    notes.push(
      "v1 and v2 infohashes: a hybrid torrent. Nothing in the link proves they belong together."
    );
  for (const urn of new Set(otherUrns)) notes.push(`Kept ${urn} under other parameters.`);
  if (lists.dn.length > 1) notes.push(`${lists.dn.length} names; kept the first.`);
  if (lists.xl.length > 1) notes.push(`${lists.xl.length} sizes; kept the first.`);

  const listed = (key: "tr" | "ws" | "xs" | "as" | "x.pe", what: string) => {
    const [kept, dropped] = unique(lists[key].filter(Boolean));
    if (dropped) notes.push(`${plural(dropped, "repeated " + what)} dropped.`);
    return kept.join("\n");
  };
  const fields: Fields = {
    v1: v1 ? toHex(v1) : "",
    v2: v2 ? toHex(v2) : "",
    name: lists.dn[0] ?? "",
    size: lists.xl[0] ?? "",
    trackers: listed("tr", "tracker"),
    webSeeds: listed("ws", "web seed"),
    sources: listed("xs", "exact source"),
    acceptable: listed("as", "acceptable source"),
    peers: listed("x.pe", "peer"),
    keywords: lists.kt.flatMap((words) => words.split(" ").filter(Boolean)).join(" "),
    selectOnly: lists.so.join(","),
    other: other.join("\n"),
  };
  const so = readSelectOnly(fields.selectOnly);
  if (typeof so === "string") fields.selectOnly = so;
  const trackers = fields.trackers ? fields.trackers.split("\n").length : 0;
  return {
    fields,
    summary: "Magnet link" + (trackers ? ` · ${plural(trackers, "tracker")}` : ""),
    notes,
  };
}

/** `so`: zero-based file indices and inclusive ranges, sorted and merged; an error when it is not. */
export function readSelectOnly(value: string): string | { error: string } {
  const text = value.replace(/\s/g, "");
  if (!text) return "";
  const error = { error: "so must be indices like 0,2,4-6." };
  const ranges: [number, number][] = [];
  for (const part of text.split(",")) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) return error;
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (!Number.isSafeInteger(to) || to < from) return error;
    ranges.push([from, to]);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [from, to] of ranges) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(",");
}

/** The inclusive ranges a normalised `so` holds, in order. */
export function selectionRanges(selectOnly: string): [number, number][] {
  return selectOnly
    .split(",")
    .filter(Boolean)
    .map((part) => {
      const [from, to = from] = part.split("-").map(Number);
      return [from, to];
    });
}

/** Whether a file index is in the ranges. */
export const isSelected = (ranges: [number, number][], index: number): boolean =>
  ranges.some(([from, to]) => from <= index && index <= to);

/** A normalised `so` with one file index added or taken out, ranges split where needed. */
export function toggleSelectOnly(selectOnly: string, index: number, on: boolean): string {
  const ranges: [number, number][] = [];
  for (const [from, to] of selectionRanges(selectOnly)) {
    if (on || index < from || index > to) ranges.push([from, to]);
    else {
      if (from < index) ranges.push([from, index - 1]);
      if (index < to) ranges.push([index + 1, to]);
    }
  }
  if (on) ranges.push([index, index]);
  const result = readSelectOnly(ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(","));
  return typeof result === "string" ? result : "";
}

const PEER = /^(?:\[[\da-f:.]+\]|[a-z\d](?:[a-z\d.-]*[a-z\d])?):(\d{1,5})$/i;
const TRACKER_SCHEMES = ["http:", "https:", "udp:", "wss:"];

export interface Checked {
  /** The fields as they are written back when left: hashes in lowercase hex, `so` merged. */
  fields: Fields;
  errors: Partial<Record<FieldKey, string>>;
  warnings: Partial<Record<FieldKey, string>>;
  /** Present when no field has an error. */
  magnet?: Magnet;
}

/** Checks every field; what is valid is normalised, what is not keeps its text and an error. */
export function checkFields(input: Fields): Checked {
  const fields = { ...input };
  const errors: Checked["errors"] = {};
  const warnings: Checked["warnings"] = {};
  const magnet: Magnet = {
    trackers: [],
    webSeeds: [],
    sources: [],
    acceptable: [],
    peers: [],
    keywords: [],
    other: [],
  };

  const v1Text = fields.v1.replace(/\s/g, "");
  if (v1Text) {
    const v1 = readV1(v1Text);
    if (v1) {
      magnet.v1 = v1;
      fields.v1 = toHex(v1);
    } else errors.v1 = "A v1 infohash is 40 hex or 32 Base32 characters.";
  }
  const v2Text = fields.v2.replace(/\s/g, "");
  if (v2Text) {
    const v2 = readV2(v2Text);
    if (typeof v2 === "string") errors.v2 = v2;
    else {
      magnet.v2 = v2;
      fields.v2 = toHex(v2);
    }
  }
  if (!v1Text && !v2Text) errors.v1 = "Enter a v1 or v2 infohash.";

  if (fields.name) {
    const problem = textProblem(fields.name);
    if (problem) errors.name = "Name holds " + problem;
    else magnet.name = fields.name;
  }
  const size = fields.size.trim();
  if (size) {
    if (/^(?:0|[1-9]\d*)$/.test(size) && Number.isSafeInteger(Number(size))) {
      magnet.size = Number(size);
      fields.size = size;
    } else errors.size = "Size is whole bytes, like 1048576.";
  }

  const urls = (key: "trackers" | "webSeeds", target: string[]) => {
    for (const [i, line] of fields[key].split("\n").entries()) {
      const value = line.trim();
      if (!value) continue;
      const problem = textProblem(value);
      if (problem) {
        errors[key] ??= `Line ${i + 1} holds ${problem}`;
        continue;
      }
      if (!URL.canParse(value)) {
        errors[key] ??= `Line ${i + 1} is not a URL.`;
        continue;
      }
      const scheme = new URL(value).protocol;
      if (key === "webSeeds" && scheme !== "http:" && scheme !== "https:")
        errors[key] ??= `Line ${i + 1} is not an http or https URL.`;
      else if (key === "trackers" && !TRACKER_SCHEMES.includes(scheme))
        warnings[key] ??= `Few clients know ${scheme}`;
      target.push(value);
    }
  };
  urls("trackers", magnet.trackers);
  urls("webSeeds", magnet.webSeeds);

  for (const [i, line] of fields.peers.split("\n").entries()) {
    const value = line.trim();
    if (!value) continue;
    const m = PEER.exec(value);
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 65535)
      errors.peers ??= `Line ${i + 1} is not host:port.`;
    else magnet.peers.push(value);
  }

  const so = readSelectOnly(fields.selectOnly);
  if (typeof so === "string") {
    fields.selectOnly = so;
    if (so) magnet.selectOnly = so;
  } else errors.selectOnly = so.error;

  for (const key of ["sources", "acceptable"] as const)
    for (const [i, line] of fields[key].split("\n").entries()) {
      const value = line.trim();
      if (!value) continue;
      const problem = textProblem(value);
      if (problem) errors[key] ??= `Line ${i + 1} holds ${problem}`;
      else magnet[key].push(value);
    }
  // Whitespace, a tab among it, only separates keywords.
  magnet.keywords = fields.keywords.split(/\s+/).filter(Boolean);
  const keywordProblem = magnet.keywords.map(textProblem).find(Boolean);
  if (keywordProblem) errors.keywords = "Keywords hold " + keywordProblem;

  for (const [i, line] of fields.other.split("\n").entries()) {
    const value = line.trim();
    if (!value) continue;
    const key = value.slice(0, value.indexOf("="));
    if (!value.includes("=") || !key) errors.other ??= `Line ${i + 1} needs key=value.`;
    else if (/[\s&#]/.test(value))
      errors.other ??= `Line ${i + 1}: write a space, & or # as %20, %26 or %23.`;
    else if (KNOWN.test(key)) {
      // Only an xt with another kind of URN reads back as another parameter.
      const reason = /^xt(?:\.\d+)?$/i.test(key) ? otherTopic(value) : "has its own field.";
      if (reason) errors.other ??= `Line ${i + 1}: ${key.toLowerCase()} ${reason}`;
      else magnet.other.push(value);
    } else magnet.other.push(value);
  }

  for (const key of ["trackers", "webSeeds", "sources", "acceptable", "peers"] as const)
    magnet[key] = unique(magnet[key])[0];

  return Object.keys(errors).length
    ? { fields, errors, warnings }
    : { fields, errors, warnings, magnet };
}

/**
 * Why an `xt=…` line cannot stay with the other parameters, read as the parser would read it
 * back; empty when it can (another kind of URN).
 */
function otherTopic(line: string): string {
  let value: string;
  try {
    value = decodeValue("xt", line.slice(line.indexOf("=") + 1));
  } catch (error) {
    return `cannot be read back: ${(error as Error).message}`;
  }
  return readUrn(value) ? "has its own field." : "";
}

const encode = (value: string) => toUrl(utf8(value));

function topics(magnet: Magnet, prefs: Prefs): string[] {
  const out: string[] = [];
  if (magnet.v1) out.push("xt=urn:btih:" + (prefs.base32 ? toBase32(magnet.v1) : toHex(magnet.v1)));
  if (magnet.v2) out.push("xt=urn:btmh:1220" + toHex(magnet.v2));
  return out;
}

/** The canonical link: one order, every value percent-encoded, so one torrent gives one text. */
export function buildMagnet(magnet: Magnet, prefs: Prefs): string {
  const params = topics(magnet, prefs);
  if (magnet.name !== undefined) params.push("dn=" + encode(magnet.name));
  if (magnet.size !== undefined) params.push("xl=" + magnet.size);
  for (const [key, list] of [
    ["tr", magnet.trackers],
    ["ws", magnet.webSeeds],
    ["xs", magnet.sources],
    ["as", magnet.acceptable],
  ] as const)
    for (const value of list) params.push(`${key}=${encode(value)}`);
  // Peers and `so` are plain ASCII that clients read without percent-decoding.
  for (const peer of magnet.peers) params.push("x.pe=" + peer);
  if (magnet.keywords.length) params.push("kt=" + encode(magnet.keywords.join(" ")));
  if (magnet.selectOnly) params.push("so=" + magnet.selectOnly);
  params.push(...magnet.other);
  return "magnet:?" + params.join("&");
}

/** The `xt` parameters alone. */
export function buildMinimal(magnet: Hashes, prefs: Prefs): string {
  return "magnet:?" + topics(magnet as Magnet, prefs).join("&");
}

/** The input: a magnet link, or a bare infohash in any of its forms. Undefined when empty. */
export function parseInput(text: string): ParsedInput | undefined {
  const value = text.trim();
  if (!value) return undefined;
  if (/^magnet:/i.test(value)) return parseMagnet(value);
  const bare = readBare(value);
  const fields = emptyFields();
  if (bare.hashes.v1) fields.v1 = toHex(bare.hashes.v1);
  if (bare.hashes.v2) fields.v2 = toHex(bare.hashes.v2);
  return { fields, summary: bare.kind, notes: [] };
}
