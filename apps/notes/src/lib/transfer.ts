/**
 * Download .md, Export all and Import.
 *
 * Export all is a zip of one `.md` per note, exactly its text, and `notes.json` beside them:
 *
 *   { "format": "tools-notes", "version": 2, "exported": "<ISO time>",
 *     "notes": [{ "file": "Shopping.md", "title": "Shopping", "created": "<ISO>", "updated": "<ISO>",
 *                 "pinned": false }] }
 *
 * Version 1 had no `pinned`. Import takes `.md`, `.markdown` and `.txt` files and zips. A zip
 * with a manifest of this format restores titles, dates and pins; anything else takes its title from its name and both dates from its
 * last-modified time. It checks everything before adding anything and names every problem.
 */
import { displayTitle } from "./search.js";
import type { NoteRecord } from "./types.js";
import { readZip, writeZip, type Deflate, type Inflate, type ZipEntry } from "./zip.js";

export const FILE_FORMAT = "tools-notes";
export const FILE_VERSION = 2;
export const MANIFEST = "notes.json";
/** The largest text file Import takes. */
export const MAX_FILE = 10 * 1024 * 1024;
/** The most a zip may unpack to; reading stops there. */
export const MAX_UNPACKED = 100 * 1024 * 1024;
/** The same for a zip Notes exported, which may hold more than other files may bring. */
export const MAX_BACKUP = 1024 * 1024 * 1024;
/** The longest title, in UTF-16 units as the title field counts them. */
export const TITLE_MAX = 200;
/** The longest file name before its extension, in code points… */
const NAME_MAX = 100;
/** …and in UTF-8 bytes, leaving room for " (nn).md" under the usual 255-byte limit. */
const NAME_BYTES = 240;

const utf8Length = (codePoint: number) =>
  codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;

/** At most NAME_MAX code points and NAME_BYTES bytes, cut between code points. */
function cutName(name: string): string {
  let bytes = 0;
  let out = "";
  for (const c of Array.from(name).slice(0, NAME_MAX)) {
    bytes += utf8Length(c.codePointAt(0)!);
    if (bytes > NAME_BYTES) break;
    out += c;
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** The local date, YYYY-MM-DD. */
/** `YYYY-MM-DD` on the local calendar. */
export const isoDate = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const trimDots = (s: string) => s.replace(/^[. ]+|[. ]+$/g, "");

/** A file name for a note, without its extension: from the title, its first line, or "Untitled". */
export function fileBase(title: string, text: string): string {
  // Whitespace first, so a tab or line break becomes a space rather than vanishing.
  const cleaned = trimDots(
    displayTitle({ title, text })
      .text.replace(/\s+/g, " ")
      .replace(/[/\\:*?"<>|\p{Cc}\p{Cs}]/gu, "")
      .replace(/ {2,}/g, " ")
  );
  const base = trimDots(cutName(cleaned));
  if (base === "") return "Untitled";
  // Windows reserves these names whatever follows the first dot.
  const dot = base.indexOf(".");
  const stem = dot < 0 ? base : base.slice(0, dot);
  return RESERVED.test(stem) ? `${stem}_${base.slice(stem.length)}` : base;
}

/** `base + ext` for each, with repeats (ignoring case) numbered: "Shopping (2).md". */
export function uniqueNames(bases: readonly string[], ext: string): string[] {
  const taken = new Set<string>();
  return bases.map((base) => {
    let name = `${base}${ext}`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})${ext}`;
    taken.add(name.toLowerCase());
    return name;
  });
}

const lineEnds = (text: string) => text.replace(/\r\n?/g, "\n");

/** Download .md: the note's text alone, named from its title. */
export function noteMarkdown(note: NoteRecord): { filename: string; text: string } {
  return { filename: `${fileBase(note.title, note.text)}.md`, text: lineEnds(note.text) };
}

/**
 * The notes to export when the open note's edits could not be saved: `open` (as typed) in place of
 * its stored record, or added when it was never stored, so what was typed last is in the export.
 */
export function withUnsaved(notes: readonly NoteRecord[], open: NoteRecord | null): NoteRecord[] {
  if (!open) return [...notes];
  return notes.some((n) => n.id === open.id)
    ? notes.map((n) => (n.id === open.id ? open : n))
    : [...notes, open];
}

/** Export all: every note as a `.md` in a zip, with the manifest. */
export async function exportAll(
  notes: readonly NoteRecord[],
  now: Date,
  deflate: Deflate | null
): Promise<{ filename: string; bytes: Uint8Array }> {
  const files = uniqueNames(
    notes.map((n) => fileBase(n.title, n.text)),
    ".md"
  );
  const encoder = new TextEncoder();
  const manifest = {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    exported: now.toISOString(),
    notes: notes.map((n, i) => ({
      file: files[i],
      title: n.title,
      created: new Date(n.created).toISOString(),
      updated: new Date(n.updated).toISOString(),
      pinned: n.pinned,
    })),
  };
  const bytes = await writeZip(
    [
      {
        name: MANIFEST,
        data: encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`),
        modified: now,
      },
      ...notes.map((n, i) => ({
        name: files[i],
        data: encoder.encode(lineEnds(n.text)),
        modified: new Date(n.updated),
      })),
    ],
    deflate
  );
  return { filename: `notes-${isoDate(now)}.zip`, bytes };
}

/** Strict UTF-8 with a BOM dropped and `\n` line ends, or null when the bytes are not UTF-8. */
export function decodeText(bytes: Uint8Array): string | null {
  try {
    return lineEnds(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

export interface ImportFile {
  name: string;
  bytes: Uint8Array;
  /** Last modified, ms since 1970. */
  modified: number;
}

export interface NewNote {
  title: string;
  text: string;
  created: number;
  updated: number;
  pinned: boolean;
}

export type ImportResult =
  | {
      ok: true;
      /** The notes to add, in order: each file's, a manifest's in its own order. */
      notes: NewNote[];
      /** Files and entries that are not Markdown or text. */
      skipped: number;
      /** Markdown entries of a manifest zip that the manifest does not list. */
      loose: number;
    }
  | { ok: false; problems: string[] };

const TEXT = /\.(?:md|markdown|txt)$/i;
const quote = (name: string) => `“${name}”`;
const baseName = (path: string) => path.split(/[/\\]/).pop() ?? "";

/**
 * An imported title as the one-line title field holds it: line breaks and tabs become one space,
 * lone surrogates go, and it is cut to TITLE_MAX units without ending on half a surrogate pair.
 */
function cutTitle(raw: string): string {
  const title = raw.replace(/[\r\n\t]+/g, " ").replace(/\p{Cs}/gu, "");
  if (title.length <= TITLE_MAX) return title;
  const code = title.charCodeAt(TITLE_MAX - 1);
  return title.slice(0, code >= 0xd800 && code <= 0xdbff ? TITLE_MAX - 1 : TITLE_MAX);
}

const titleFromName = (path: string) => cutTitle(baseName(path).replace(TEXT, "")).trim();

/** Whether Import reads a zip entry: Markdown or text, but not macOS's `__MACOSX/` or dot-files. */
function importable(path: string): boolean {
  const base = baseName(path);
  return TEXT.test(base) && !base.startsWith(".") && !/(?:^|[/\\])__MACOSX[/\\]/.test(path);
}

/** A text file's contents, or the problem with it, without naming where it came from. */
function readText(bytes: Uint8Array, limit = MAX_FILE): { text: string } | { problem: string } {
  if (bytes.length > limit) return { problem: "is over 10 MB" };
  const text = decodeText(bytes);
  return text === null ? { problem: "is not UTF-8 text" } : { text };
}

interface ManifestNote {
  file: string;
  title: string;
  created: number;
  updated: number;
  pinned: boolean;
}

type Manifest = { ok: true; notes: ManifestNote[] } | { ok: false; problems: string[] } | null;

/** The manifest's notes, its problems, or null when `notes.json` is not a Notes manifest. */
function readManifest(entry: ZipEntry): Manifest {
  const text = decodeText(entry.data);
  if (text === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const m = value as Record<string, unknown>;
  if (m.format !== FILE_FORMAT) return null;
  const fail = (problem: string): Manifest => ({ ok: false, problems: [problem] });
  if (m.version !== 1 && m.version !== FILE_VERSION)
    return fail(
      typeof m.version === "number" && m.version > FILE_VERSION
        ? `${MANIFEST} is version ${m.version}, from a newer version of Notes.`
        : `${MANIFEST} has a version (${JSON.stringify(m.version) ?? "none"}) Notes does not read.`
    );
  if (!Array.isArray(m.notes)) return fail(`${MANIFEST} has no list of notes.`);

  const problems: string[] = [];
  const notes: ManifestNote[] = [];
  const files = new Set<string>();
  m.notes.forEach((item: unknown, i) => {
    const n = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    if (typeof n.file !== "string" || n.file === "") {
      problems.push(`${MANIFEST}: note ${i + 1} has no file name.`);
      return;
    }
    const where = `${MANIFEST}: ${quote(n.file)}`;
    if (files.has(n.file)) problems.push(`${where} is listed twice.`);
    files.add(n.file);
    if (typeof n.title !== "string") problems.push(`${where} has no title.`);
    const created = typeof n.created === "string" ? Date.parse(n.created) : NaN;
    const updated = typeof n.updated === "string" ? Date.parse(n.updated) : NaN;
    if (Number.isNaN(created)) problems.push(`${where} has no valid created date.`);
    if (Number.isNaN(updated)) problems.push(`${where} has no valid updated date.`);
    // Version 1 had no pins.
    if (m.version !== 1 && typeof n.pinned !== "boolean")
      problems.push(`${where} does not say whether it is pinned.`);
    if (typeof n.title === "string")
      notes.push({ file: n.file, title: n.title, created, updated, pinned: n.pinned === true });
  });
  return problems.length ? { ok: false, problems } : { ok: true, notes };
}

/**
 * A zip's notes, skipped and loose counts, or its problems, each naming `entry` paths only.
 * `entries` are the manifest and the importable entries; `others` names the rest.
 */
function readZipNotes(
  entries: readonly ZipEntry[],
  others: readonly string[]
): {
  notes: NewNote[];
  skipped: number;
  loose: number;
  problems: string[];
} {
  const out = {
    notes: [] as NewNote[],
    // An entry whose name ends in a separator is a folder, not a file.
    skipped: others.filter((name) => baseName(name) !== "").length,
    loose: 0,
    problems: [] as string[],
  };
  const fromEntry = (
    entry: ZipEntry,
    title: string,
    created: number,
    updated: number,
    limit = MAX_FILE,
    pinned = false
  ) => {
    const r = readText(entry.data, limit);
    if ("problem" in r) out.problems.push(`${quote(entry.name)} ${r.problem}.`);
    else out.notes.push({ title, text: r.text, created, updated, pinned });
  };

  const manifestEntry = entries.find((e) => e.name === MANIFEST);
  const manifest = manifestEntry ? readManifest(manifestEntry) : null;
  if (manifest && !manifest.ok) return { ...out, problems: manifest.problems };
  const listed = new Set<string>();
  if (manifest) {
    const byName = new Map<string, ZipEntry>();
    for (const e of entries) if (!byName.has(e.name)) byName.set(e.name, e);
    for (const n of manifest.notes) {
      const entry = byName.get(n.file);
      if (!entry)
        out.problems.push(
          others.includes(n.file)
            ? `${MANIFEST} lists ${quote(n.file)}, which is not a Markdown or text file.`
            : `${MANIFEST} lists ${quote(n.file)}, which is not in the zip.`
        );
      else fromEntry(entry, cutTitle(n.title), n.created, n.updated, MAX_BACKUP, n.pinned);
      listed.add(n.file);
    }
  }

  for (const entry of entries) {
    if (manifest && (entry === manifestEntry || listed.has(entry.name))) continue;
    if (!importable(entry.name)) {
      // A notes.json that is not a Notes manifest.
      out.skipped++;
      continue;
    }
    if (manifest) out.loose++;
    const time = +entry.modified;
    fromEntry(entry, titleFromName(entry.name), time, time);
  }
  return out;
}

/** What Import would add from these files, or every problem with them. Adds nothing itself. */
export async function parseImport(
  files: readonly ImportFile[],
  inflate: Inflate | null
): Promise<ImportResult> {
  const problems: string[] = [];
  const notes: NewNote[] = [];
  let skipped = 0;
  let loose = 0;
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      // Export all has no limits, so its zips, told by their manifest, are read past the usual ones.
      const own = await readZip(file.bytes, {
        inflate,
        maxTotal: MAX_UNPACKED,
        want: (name) => name === MANIFEST,
      });
      const exported = own.ok && own.entries[0] && readManifest(own.entries[0])?.ok;
      const read = await readZip(file.bytes, {
        inflate,
        maxTotal: exported ? MAX_BACKUP : MAX_UNPACKED,
        want: (name) => name === MANIFEST || importable(name),
      });
      if (!read.ok) {
        problems.push(`${quote(file.name)}: ${read.problem}`);
        continue;
      }
      const r = readZipNotes(read.entries, read.skipped);
      problems.push(...r.problems.map((p) => `${quote(file.name)}: ${p}`));
      notes.push(...r.notes);
      skipped += r.skipped;
      loose += r.loose;
    } else if (TEXT.test(file.name)) {
      const r = readText(file.bytes);
      if ("problem" in r) problems.push(`${quote(file.name)} ${r.problem}.`);
      else
        notes.push({
          title: titleFromName(file.name),
          text: r.text,
          created: file.modified,
          updated: file.modified,
          pinned: false,
        });
    } else skipped++;
  }
  return problems.length ? { ok: false, problems } : { ok: true, notes, skipped, loose };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The bar after an import: "Added 12 notes. Skipped 3 files that are not Markdown." */
export function importSummary(result: { notes: number; skipped: number; loose: number }): string {
  let s =
    result.notes === 0 ? "Added no notes." : `Added ${plural(result.notes, "note", "notes")}.`;
  if (result.loose > 0)
    s += ` ${result.loose} ${result.loose === 1 ? "was" : "were"} not in the manifest.`;
  if (result.skipped > 0)
    s += ` Skipped ${plural(result.skipped, "file that is", "files that are")} not Markdown.`;
  return s;
}
