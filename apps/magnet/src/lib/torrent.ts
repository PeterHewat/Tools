import { formatCount } from "@tools/ui";
import { digest, toHex } from "@tools/bytes";
import { binary, decode, get } from "./bencode.js";
import type { BDict, BValue } from "./bencode.js";
import type { Hashes } from "./infohash.js";
import { emptyFields } from "./magnet.js";
import type { Fields } from "./magnet.js";

/** Torrent files are read whole; Digests reads files up to the same size. */
export const MAX_TORRENT_BYTES = 64 * 1024 * 1024;
export const TOO_LARGE = "Torrent files must be 64 MiB or smaller.";

export type Version = "v1" | "v2" | "hybrid";

export interface TorrentFile {
  /** As `so` numbers it: the place in the v1 file list, padding counted; v2-only, tree order. */
  index: number;
  path: string;
  size: number;
  padding: boolean;
  /** The path's bytes are not UTF-8 in any encoding the torrent names; shown with �. */
  notUtf8: boolean;
}

export interface Torrent {
  version: Version;
  hashes: Hashes;
  /** Set when the metadata cannot be trusted (a duplicate key); the hashes still stand. */
  error?: string;
  name: string;
  nameNotUtf8: boolean;
  /** Bytes of content, padding files left out. */
  size: number;
  files: TorrentFile[];
  pieceLength?: number;
  pieceCount?: number;
  private: boolean;
  /** Trackers by tier: `announce-list`, else `announce` as one tier. */
  trackers: string[][];
  webSeeds: string[];
  createdBy?: string;
  /** `YYYY-MM-DD HH:MM:SS UTC`, or the raw integer when it is out of range. */
  creationDate?: string;
  comment?: string;
  source?: string;
  warnings: string[];
}

/** 9999-12-31 23:59:59 UTC, in seconds: anything later is likely milliseconds. */
const LAST_DATE = 253402300799;
const PADDING_NAME = /^_____padding_file_/;

const fatal = new TextDecoder("utf-8", { fatal: true });
const lossy = new TextDecoder("utf-8");

/** Reads a `.torrent` file. Throws with the message to show when it is no torrent at all. */
export async function readTorrent(bytes: Uint8Array<ArrayBuffer>): Promise<Torrent> {
  if (bytes.length > MAX_TORRENT_BYTES) throw new Error(TOO_LARGE);
  const decoded = decode(bytes);
  const { root } = decoded;
  const info = get(root, "info");
  if (info?.type !== "dict") throw new Error("Not a torrent: it has no info dictionary.");
  const warnings = new Warnings(decoded.warnings);

  const metaVersion = get(info, "meta version");
  const isV1 = !!get(info, "pieces") && (!!get(info, "length") || !!get(info, "files"));
  const isV2 = metaVersion?.type === "int" && metaVersion.value === 2 && !!get(info, "file tree");
  if (metaVersion && !(metaVersion.type === "int" && metaVersion.value === 2))
    warnings.push(
      metaVersion.type === "int"
        ? `Unknown meta version ${metaVersion.value}.`
        : "meta version is not an integer."
    );
  let version: Version = isV1 && isV2 ? "hybrid" : isV2 ? "v2" : "v1";
  if (!isV1 && !isV2) {
    if (metaVersion?.type === "int" && metaVersion.value === 2) {
      version = "v2";
      warnings.push("A v2 torrent needs a file tree in info.");
    } else warnings.push("A v1 torrent needs pieces, and length or files, in info.");
  }

  // The hash of the info value's bytes exactly as they are in the file, never a re-encoding.
  const span = bytes.subarray(info.start, info.end);
  const hashes: Hashes = {};
  if (version !== "v2") hashes.v1 = await digest(span, "SHA-1");
  if (version !== "v1") hashes.v2 = await digest(span, "SHA-256");

  const encoding = textOf(get(root, "encoding"));
  const text = (dict: BValue | undefined, key: string) => readText(dict, key, encoding);
  const name = text(info, "name");

  const torrent: Torrent = {
    version,
    hashes,
    name: name?.text ?? "",
    nameNotUtf8: name?.notUtf8 ?? false,
    size: 0,
    files: [],
    private: false,
    trackers: [],
    webSeeds: [],
    warnings: [],
  };
  if (decoded.problems.length) {
    torrent.error = decoded.problems[0] + " The infohash is of the bytes as they are.";
    torrent.warnings = warnings.list();
    return torrent;
  }
  if (!name) warnings.push("info has no name.");

  const pieceLength = int(get(info, "piece length"));
  if (pieceLength === undefined || pieceLength <= 0)
    warnings.push("info has no valid piece length.");
  else torrent.pieceLength = pieceLength;

  const v1Files = isV1
    ? readV1Files(info, torrent.name, torrent.nameNotUtf8, encoding, warnings)
    : undefined;
  const v2Files = version !== "v1" ? readFileTree(get(info, "file tree"), warnings) : undefined;
  torrent.files = (v1Files ?? v2Files ?? []).map((file, index) => ({ ...file, index }));
  torrent.size = torrent.files.reduce((sum, f) => sum + (f.padding ? 0 : f.size), 0);

  if (v1Files) {
    const pieces = get(info, "pieces");
    if (pieces?.type === "bytes") {
      if (pieces.value.length % 20)
        warnings.push(`pieces is ${pieces.value.length} bytes, not a multiple of 20.`);
      torrent.pieceCount = Math.floor(pieces.value.length / 20);
      const all = v1Files.reduce((sum, f) => sum + f.size, 0);
      if (pieceLength) {
        const needed = Math.ceil(all / pieceLength);
        if (needed !== torrent.pieceCount)
          warnings.push(
            `pieces holds ${torrent.pieceCount} hashes; the size and piece length need ${needed}.`
          );
      }
    } else warnings.push("pieces is not a string.");
  }
  if (v2Files) {
    if (pieceLength && (pieceLength < 16384 || (pieceLength & (pieceLength - 1)) !== 0))
      warnings.push("A v2 piece length must be a power of two of at least 16 KiB.");
    if (!v1Files && pieceLength)
      torrent.pieceCount = v2Files.reduce((n, f) => n + Math.ceil(f.size / pieceLength), 0);
    if (pieceLength) checkPieceLayers(root, v2Files, pieceLength, warnings);
  }
  if (v1Files && v2Files) {
    const listed = (files: Omit<TorrentFile, "index">[]) =>
      files
        .filter((f) => !f.padding)
        .map((f) => `${f.path}\u0000${f.size}`)
        .sort()
        .join("\n");
    // A multi-file v1 list's paths are under the name; the tree's are too, as v2 lists them.
    if (listed(v1Files) !== listed(v2Files))
      warnings.push("The v1 file list and the v2 file tree disagree.");
  }

  const priv = get(info, "private");
  if (priv) {
    torrent.private = binary(bytes.subarray(priv.start, priv.end)) === "i1e";
    if (!torrent.private)
      warnings.push(
        `private is ${binary(bytes.subarray(priv.start, priv.end)).slice(0, 20)}, not i1e; read as not private.`
      );
  }

  const announceList = get(root, "announce-list");
  if (announceList?.type === "list")
    for (const tier of announceList.items) {
      const urls = tier.type === "list" ? tier.items.map(textOf).filter(isText) : [];
      if (urls.length) torrent.trackers.push(urls);
    }
  if (!torrent.trackers.length) {
    const announce = textOf(get(root, "announce"));
    if (announce) torrent.trackers.push([announce]);
  }
  const urlList = get(root, "url-list");
  if (urlList?.type === "bytes") torrent.webSeeds = [textOf(urlList)!].filter(Boolean);
  else if (urlList?.type === "list") torrent.webSeeds = urlList.items.map(textOf).filter(isText);

  torrent.createdBy = text(root, "created by")?.text;
  torrent.comment = text(root, "comment")?.text;
  torrent.source = text(info, "source")?.text;
  const created = get(root, "creation date");
  if (created?.type === "int") {
    if (created.value >= 0 && created.value <= LAST_DATE)
      torrent.creationDate =
        new Date(created.value * 1000).toISOString().slice(0, 19).replace("T", " ") + " UTC";
    else {
      torrent.creationDate = String(created.value);
      warnings.push("creation date is out of range; it may be in milliseconds.");
    }
  }
  if (torrent.private)
    warnings.push(
      "Private: clients use only its trackers, so a link without trackers finds no peers."
    );
  torrent.warnings = warnings.list();
  return torrent;
}

/**
 * Warnings said once each: one that comes up for many files (a bad path part, a missing piece
 * layer) is given for the first, with how many more there are, so a large torrent cannot bury the
 * card in repeats.
 */
class Warnings {
  private kinds = new Map<string, { text: string; count: number }>();
  constructor(initial: readonly string[] = []) {
    for (const text of initial) this.push(text);
  }
  push(text: string, kind = text): void {
    const seen = this.kinds.get(kind);
    if (seen) seen.count++;
    else this.kinds.set(kind, { text, count: 1 });
  }
  list(): string[] {
    return [...this.kinds.values()].map(({ text, count }) =>
      count === 1
        ? text
        : `${text} ${count - 1 === 1 ? "1 more like it" : `${formatCount(count - 1)} more like it`}.`
    );
  }
}

const isText = (value: string | undefined): value is string => !!value;
const int = (value: BValue | undefined) => (value?.type === "int" ? value.value : undefined);

/** A string value read as UTF-8, bad bytes as �. */
function textOf(value: BValue | undefined): string | undefined {
  return value?.type === "bytes" ? lossy.decode(value.value) : undefined;
}

interface Text {
  text: string;
  notUtf8: boolean;
}

/**
 * A name or path part: the `.utf-8` key where present; else the plain key if it is UTF-8; else
 * the torrent's `encoding` when the browser knows it; else UTF-8 with � for bad bytes.
 */
function readText(dict: BValue | undefined, key: string, encoding?: string): Text | undefined {
  const utf = get(dict, key + ".utf-8");
  if (utf?.type === "bytes") return decodeText(utf.value, encoding);
  const plain = get(dict, key);
  return plain?.type === "bytes" ? decodeText(plain.value, encoding) : undefined;
}

function decodeText(bytes: Uint8Array, encoding?: string): Text {
  try {
    return { text: fatal.decode(bytes), notUtf8: false };
  } catch {
    /* not UTF-8: try what the torrent says it is */
  }
  if (encoding && !/^utf-?8$/i.test(encoding))
    try {
      return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), notUtf8: false };
    } catch {
      /* an encoding the browser does not know, or bytes that are not in it */
    }
  return { text: lossy.decode(bytes), notUtf8: true };
}

/** Checks a path's parts; the first bad part gives a warning. */
function checkPart(part: string, path: string, warnings: Warnings): void {
  if (part === "" || part === "." || part === ".." || /[/\\]/.test(part))
    warnings.push(`Unsafe path part in ${path || "(empty)"}: ${JSON.stringify(part)}.`, "path");
}

function isPadding(attr: BValue | undefined, name: string): boolean {
  return (attr?.type === "bytes" && binary(attr.value).includes("p")) || PADDING_NAME.test(name);
}

function readV1Files(
  info: BDict,
  name: string,
  nameNotUtf8: boolean,
  encoding: string | undefined,
  warnings: Warnings
): Omit<TorrentFile, "index">[] {
  const length = int(get(info, "length"));
  const files = get(info, "files");
  if (files?.type !== "list") {
    if (length === undefined || length < 0) warnings.push("info has no valid length.");
    return [
      {
        path: name,
        size: Math.max(0, length ?? 0),
        padding: isPadding(get(info, "attr"), name),
        notUtf8: nameNotUtf8,
      },
    ];
  }
  const out: Omit<TorrentFile, "index">[] = [];
  for (const file of files.items) {
    const size = int(get(file, "length"));
    if (size === undefined || size < 0) warnings.push("A file in files has no valid length.");
    const parts = get(file, "path.utf-8") ?? get(file, "path");
    const names: string[] = [];
    let notUtf8 = false;
    if (parts?.type !== "list" || !parts.items.length) warnings.push("A file has an empty path.");
    else
      for (const part of parts.items) {
        if (part.type !== "bytes") {
          warnings.push("A path part is not a string.");
          names.push("?");
          continue;
        }
        const read = decodeText(part.value, encoding);
        notUtf8 ||= read.notUtf8;
        names.push(read.text);
      }
    const path = names.join("/");
    for (const part of names) checkPart(part, path, warnings);
    out.push({
      path,
      size: Math.max(0, size ?? 0),
      padding: isPadding(get(file, "attr"), names.at(-1) ?? ""),
      notUtf8,
    });
  }
  return out;
}

/** The files of a v2 `file tree`, in tree order, with their `pieces root` where given. */
function readFileTree(
  tree: BValue | undefined,
  warnings: Warnings
): (Omit<TorrentFile, "index"> & { root?: Uint8Array })[] {
  const out: (Omit<TorrentFile, "index"> & { root?: Uint8Array })[] = [];
  if (tree?.type !== "dict") return out;
  const walk = (dict: BDict, parts: string[], depth: number) => {
    for (const { key, value } of dict.entries) {
      if (value.type !== "dict") {
        warnings.push("A file tree entry is not a dictionary.");
        continue;
      }
      if (key === "") {
        const size = int(get(value, "length"));
        if (size === undefined || size < 0)
          warnings.push("A file in the file tree has no valid length.");
        const root = get(value, "pieces root");
        const read = parts.map((part) => decodeText(Uint8Array.from(part, (c) => c.charCodeAt(0))));
        const path = read.map((r) => r.text).join("/");
        if (!parts.length) warnings.push("A file has an empty path.");
        for (const r of read) checkPart(r.text, path, warnings);
        out.push({
          path,
          size: Math.max(0, size ?? 0),
          padding: isPadding(get(value, "attr"), read.at(-1)?.text ?? ""),
          notUtf8: read.some((r) => r.notUtf8),
          ...(root?.type === "bytes" ? { root: root.value } : {}),
        });
      } else if (depth < 60) walk(value, [...parts, key], depth + 1);
    }
  };
  walk(tree, [], 0);
  return out;
}

function checkPieceLayers(
  root: BDict,
  files: { path: string; size: number; root?: Uint8Array }[],
  pieceLength: number,
  warnings: Warnings
): void {
  const layers = get(root, "piece layers");
  // Looked up once per file: a map, so a torrent of many files is not read quadratically.
  const byRoot = new Map(
    layers?.type === "dict" ? layers.entries.map((e) => [e.key, e.value]) : []
  );
  for (const file of files) {
    if (file.size <= pieceLength) continue;
    const layer = file.root ? byRoot.get(binary(file.root)) : undefined;
    if (layer?.type !== "bytes")
      warnings.push(`${file.path} has no piece layers entry.`, "no layer");
    else if (layer.value.length !== Math.ceil(file.size / pieceLength) * 32)
      warnings.push(`${file.path}'s piece layer is the wrong length.`, "layer length");
  }
}

/**
 * The fields a torrent fills: its infohashes, name, every tracker in tier order with repeats
 * dropped, and its web seeds. The size is left empty, as most clients leave `xl` out.
 */
export function torrentFields(torrent: Torrent): Fields {
  return {
    ...emptyFields(),
    v1: torrent.hashes.v1 ? toHex(torrent.hashes.v1) : "",
    v2: torrent.hashes.v2 ? toHex(torrent.hashes.v2) : "",
    name: torrent.name,
    trackers: [...new Set(torrent.trackers.flat())].join("\n"),
    webSeeds: [...new Set(torrent.webSeeds)].join("\n"),
  };
}
