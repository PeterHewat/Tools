/** Text folded for matching, with a map from each folded unit back to the original text. */
export interface Folded {
  text: string;
  /** `map[i]` is the original offset of folded unit `i`; `map[text.length]` is the original length. */
  map: number[];
  /** `ends[i]` is the original end offset of the character folded unit `i` came from. */
  ends: number[];
}

export interface Range {
  from: number;
  to: number;
}

const MARK = /\p{M}/u;

/** NFD, combining marks removed, lower-cased; every folded unit remembers its original character. */
export function fold(text: string): Folded {
  let out = "";
  const map: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const ch of text) {
    for (const part of ch.normalize("NFD")) {
      if (MARK.test(part)) continue;
      const lower = part.toLowerCase();
      for (let i = 0; i < lower.length; i++) {
        map.push(offset);
        ends.push(offset + ch.length);
      }
      out += lower;
    }
    offset += ch.length;
  }
  map.push(text.length);
  return { text: out, map, ends };
}

export function queryWords(query: string): string[] {
  return fold(query)
    .text.split(/\s+/)
    .filter((w) => w !== "");
}

/** Every occurrence of every word, in original offsets, sorted and merged where they overlap. */
export function findAll(folded: Folded, words: readonly string[]): Range[] {
  const found: Range[] = [];
  for (const word of words) {
    if (word === "") continue;
    let at = folded.text.indexOf(word);
    while (at !== -1) {
      found.push({ from: folded.map[at]!, to: folded.ends[at + word.length - 1]! });
      at = folded.text.indexOf(word, at + 1);
    }
  }
  found.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: Range[] = [];
  for (const r of found) {
    const last = merged[merged.length - 1];
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else merged.push({ ...r });
  }
  return merged;
}

interface FoldedNote {
  title: string;
  text: string;
}

/** Each note's folded title and text, with what they were folded from. */
const foldedNotes = new WeakMap<object, { from: FoldedNote; folded: FoldedNote }>();

/**
 * A note's title and text folded for matching, once per note: the list filters every note on each
 * render while a search is active. Stored notes are replaced on save, never changed in place; an
 * object that does change is folded again.
 */
export function foldedNote(note: { title: string; text: string }): FoldedNote {
  const cached = foldedNotes.get(note);
  if (cached && cached.from.title === note.title && cached.from.text === note.text)
    return cached.folded;
  const folded = { title: fold(note.title).text, text: fold(note.text).text };
  foldedNotes.set(note, { from: { title: note.title, text: note.text }, folded });
  return folded;
}

/** True when every word is in the title or the text. */
export function matches(note: { title: string; text: string }, words: readonly string[]): boolean {
  const { title, text } = foldedNote(note);
  return words.every((w) => title.includes(w) || text.includes(w));
}

const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** The text around the first match, with marks relative to it; null when the text has none. */
export function snippet(
  text: string,
  words: readonly string[],
  width = 80
): { text: string; marks: Range[] } | null {
  const ranges = findAll(fold(text), words);
  const first = ranges[0];
  if (!first) return null;
  let start = Math.max(0, first.from - Math.floor(width / 4));
  let end = Math.min(text.length, Math.max(first.to, start + width));
  if (start > 0 && isLow(text.charCodeAt(start))) start--;
  if (end < text.length && isLow(text.charCodeAt(end))) end++;
  const head = start > 0 ? "…" : "";
  const tail = end < text.length ? "…" : "";
  const body = text.slice(start, end).replace(/\s/g, " ");
  const shift = head.length - start;
  const marks: Range[] = [];
  for (const r of ranges) {
    if (r.to <= start || r.from >= end) continue;
    marks.push({ from: Math.max(r.from, start) + shift, to: Math.min(r.to, end) + shift });
  }
  return { text: head + body + tail, marks };
}

export type Sort = "changed" | "created" | "title";

export function displayTitle(note: { title: string; text: string }): {
  text: string;
  fallback: boolean;
} {
  const title = note.title.trim();
  if (title !== "") return { text: title, fallback: false };
  for (const line of note.text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const stripped = line
      .replace(/^\s*(?:(?:#{1,6}|>)(?:\s+|$))*/, "")
      .replace(/^(?:[-*+]|\d+[.)])\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
      .replace(/(?<![\p{L}\p{N}])([*_])(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}])/gu, "$2")
      .trim();
    return { text: stripped === "" ? "Untitled" : stripped, fallback: true };
  }
  return { text: "Untitled", fallback: true };
}

/** The notes in `sort` order, pinned notes first. */
export function sortNotes<
  T extends { title: string; text: string; created: number; updated: number; pinned: boolean },
>(notes: readonly T[], sort: Sort): T[] {
  const order: (a: T, b: T) => number =
    sort === "changed"
      ? (a, b) => b.updated - a.updated
      : sort === "created"
        ? (a, b) => b.created - a.created
        : (a, b) =>
            displayTitle(a).text.localeCompare(displayTitle(b).text, undefined, {
              numeric: true,
              sensitivity: "base",
            });
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || order(a, b));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `14:05` for a time on the same local day as `now`, otherwise `YYYY-MM-DD`. */
export function listTime(ms: number, now: Date): string {
  const d = new Date(ms);
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return date === today ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}
