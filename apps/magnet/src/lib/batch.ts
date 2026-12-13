import { toHex } from "@tools/bytes";
import { toBase32 } from "./base32.js";
import { buildMagnet, buildMinimal, checkFields, FIELD_KEYS, parseInput } from "./magnet.js";
import type { Fields, Prefs } from "./magnet.js";
import { torrentFields } from "./torrent.js";
import type { Torrent } from "./torrent.js";

export const BATCH_OUTPUTS = ["link", "minimal", "v1-hex", "v1-base32", "v2-hex"] as const;
export type BatchOutput = (typeof BATCH_OUTPUTS)[number];

/** So a stray paste or a folder of torrents cannot hang the page. */
export const MAX_LINES = 10_000;
export const MAX_FILES = 500;

/** One item to convert: a line or a torrent file, read into fields or not. */
export interface Source {
  /** "Line 4", or the file's name. */
  label: string;
  fields?: Fields;
  error?: string;
}

const count = (n: number) => n.toLocaleString("en-US");

/** The lines that hold something, each read as the Link view's input is; past the limit, counted. */
export function readLines(text: string): { sources: Source[]; over: number } {
  const sources: Source[] = [];
  let over = 0;
  for (const [i, line] of text.split("\n").entries()) {
    if (!line.trim()) continue;
    if (sources.length >= MAX_LINES) {
      over++;
      continue;
    }
    const label = `Line ${i + 1}`;
    try {
      sources.push({ label, fields: parseInput(line)!.fields });
    } catch (error) {
      sources.push({ label, error: (error as Error).message });
    }
  }
  return { sources, over };
}

/** A torrent file read: its fields, or its error when its metadata cannot be trusted. */
export function torrentSource(label: string, torrent: Torrent): Source {
  return torrent.error
    ? { label, error: torrent.error }
    : { label, fields: torrentFields(torrent) };
}

/** What did not fit under the limits, said once. */
export function overLimits(lines: number, files: number): string[] {
  const said = (n: number, what: string) =>
    `${count(n)} ${what}${n === 1 ? "" : "s"} over the limit ${n === 1 ? "was" : "were"} not read.`;
  return [...(lines ? [said(lines, "line")] : []), ...(files ? [said(files, "file")] : [])];
}

/** The output line of each item that converts, in order, and an error for each that does not. */
export function convert(
  sources: Source[],
  output: BatchOutput,
  prefs: Prefs
): { lines: string[]; errors: string[] } {
  const lines: string[] = [];
  const errors: string[] = [];
  for (const source of sources) {
    const result = source.fields ? one(source.fields, output, prefs) : { error: source.error! };
    if ("error" in result) errors.push(`${source.label}: ${result.error}`);
    else lines.push(result.line);
  }
  return { lines, errors };
}

function one(
  fields: Fields,
  output: BatchOutput,
  prefs: Prefs
): { line: string } | { error: string } {
  const checked = checkFields(fields);
  if (!checked.magnet) {
    const key = FIELD_KEYS.find((k) => checked.errors[k])!;
    return { error: checked.errors[key]! };
  }
  const { magnet } = checked;
  switch (output) {
    case "link":
      return { line: buildMagnet(magnet, prefs) };
    case "minimal":
      return { line: buildMinimal(magnet, prefs) };
    case "v1-hex":
    case "v1-base32":
      if (!magnet.v1) return { error: "v2 only; it has no v1 infohash." };
      return { line: output === "v1-hex" ? toHex(magnet.v1) : toBase32(magnet.v1) };
    case "v2-hex":
      if (!magnet.v2) return { error: "v1 only; it has no v2 infohash." };
      return { line: toHex(magnet.v2) };
  }
}
