/** The words the page shows, worked out from plain data: the status line, list rows, Settings. */
import { formatBytes } from "@tools/ui";
import { displayTitle, snippet, type Range } from "./search.js";

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "12 words · 80 characters". */
export const countLine = (words: number, characters: number): string =>
  `${count(words, "word", "words")} · ${count(characters, "character", "characters")}`;

/** Why a save was refused, in the status line's words. */
export function saveFailureReason(error: unknown): string {
  const name =
    typeof error === "object" && error !== null ? (error as { name?: unknown }).name : "";
  return name === "QuotaExceededError" ? "Storage is full" : "Storage is not available";
}

/**
 * The bar when the note store cannot be opened (no IndexedDB, blocked site data, some private
 * windows), naming why when the browser said.
 */
export function noStorageMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const reason = raw.trim();
  const said = reason === "" ? "" : /[.!?]$/.test(reason) ? `${reason} ` : `${reason}. `;
  return `This browser is not keeping notes. ${said}Download to keep this one.`;
}

/** The list's footer. */
export const exportLine = (lastExport: string | null): string =>
  lastExport ? `Last export ${lastExport}` : "Never exported";

/** The notes' own size: the UTF-8 bytes of their text. */
export function textBytes(notes: readonly { text: string }[]): number {
  const encoder = new TextEncoder();
  let total = 0;
  for (const n of notes) total += encoder.encode(n.text).byteLength;
  return total;
}

/**
 * Settings' storage line, one sentence a part: what the whole site stores (when the browser says),
 * the notes' own total, and whether the browser keeps it under pressure (when it says).
 */
export function storageLines(info: {
  usage: number | null;
  notes: number;
  persisted: boolean | null;
}): string[] {
  const lines: string[] = [];
  if (info.usage !== null) lines.push(`This site stores ${formatBytes(info.usage)}`);
  lines.push(`Notes take ${formatBytes(info.notes)}`);
  if (info.persisted !== null)
    lines.push(
      info.persisted ? "Kept under storage pressure" : "May be cleared under storage pressure"
    );
  return lines;
}

/** Longest line of text a row shows; CSS cuts it to the row's width. */
const LINE_MAX = 160;

/**
 * The line of text under a row's title: around the first match while searching, otherwise the
 * first line of text, or the one after it when that line already stands in for the title.
 */
export function rowLine(
  note: { title: string; text: string },
  words: readonly string[]
): { text: string; marks: Range[] } {
  if (words.length) {
    const found = snippet(note.text, words);
    if (found) return found;
  }
  const lines = note.text.split("\n").filter((l) => l.trim() !== "");
  const line = (displayTitle(note).fallback ? lines[1] : lines[0]) ?? "";
  const flat = line.replace(/\s+/g, " ").trim();
  if (flat.length <= LINE_MAX) return { text: flat, marks: [] };
  const high = flat.charCodeAt(LINE_MAX - 1);
  const cut = high >= 0xd800 && high <= 0xdbff ? LINE_MAX - 1 : LINE_MAX;
  return { text: `${flat.slice(0, cut)}…`, marks: [] };
}
