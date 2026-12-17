/**
 * Text compared line by line with some whitespace ignored, for the Ignore settings. Pure.
 *
 * The diff view's own comparison cannot ignore anything: it maps positions between its changes as
 * equal offsets on both sides, so lines that compare equal but differ in length would put every
 * later re-comparison out of step. This one compares whole texts each time, the way JSON mode
 * does, with a Myers diff over each line's key: the line with what is ignored taken out. The
 * chunks it gives are in the texts' own offsets, whole lines, as `textChunks` gives them.
 */
import type { DiffChunk } from "@tools/editor/diff";
import { COST_CAP, myersPairs } from "./json-compare.js";

export interface Ignore {
  /** A carriage return at the end of a line: CRLF against LF. */
  lineEndings: boolean;
  /** Spaces and tabs at the end of a line. */
  trailing: boolean;
  /** Any run of spaces and tabs is the same as one; trailing ones are ignored too, as git's -b. */
  amount: boolean;
}

export const NO_IGNORE: Ignore = { lineEndings: false, trailing: false, amount: false };

export const ignoresAny = (ignore: Ignore): boolean =>
  ignore.lineEndings || ignore.trailing || ignore.amount;

/** "line endings and trailing whitespace": what is ignored, for the status line. */
export function ignoredText(ignore: Ignore): string {
  const parts = [
    ignore.lineEndings && "line endings",
    // Amount covers trailing whitespace too.
    ignore.amount ? "amount of whitespace" : ignore.trailing && "trailing whitespace",
  ].filter((p): p is string => !!p);
  return parts.join(" and ");
}

/** A line as it is compared: what is ignored taken out. */
export function lineKey(line: string, ignore: Ignore): string {
  let key = line;
  if (ignore.lineEndings && key.endsWith("\r")) key = key.slice(0, -1);
  if (ignore.amount) key = key.replace(/[ \t]+/g, " ");
  if (ignore.trailing || ignore.amount) key = key.replace(/[ \t]+$/, "");
  return key;
}

/**
 * Where each line starts. Lines end at "\n" only; after a final "\n" there is no line, so the
 * empty text has none.
 */
function starts(text: string): number[] {
  const out = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(i + 1);
  if (out[out.length - 1] === text.length) out.pop();
  return out;
}

/**
 * Each line's key as a number, so the diff compares numbers. A last line with no break after it
 * differs from the same line with one, unless line endings are ignored: the final line break is
 * one of them.
 */
function lineIds(text: string, s: readonly number[], ignore: Ignore, ids: Map<string, number>) {
  return s.map((start, i) => {
    const next = i + 1 < s.length ? s[i + 1] : text.length;
    const end = text[next - 1] === "\n" ? next - 1 : next;
    const open = end === text.length && !ignore.lineEndings;
    // A line holds no "\n", so the mark cannot be a line's own text.
    const key = lineKey(text.slice(start, end), ignore) + (open ? "\n" : "");
    let n = ids.get(key);
    if (n === undefined) ids.set(key, (n = ids.size));
    return n;
  });
}

export interface LineComparison {
  chunks: DiffChunk[];
  /** The cost cap was spent: what was left is one change, not the smallest set. */
  approximate: boolean;
}

export function compareLines(
  before: string,
  after: string,
  ignore: Ignore,
  cap = COST_CAP
): LineComparison {
  const sa = starts(before);
  const sb = starts(after);
  const ids = new Map<string, number>();
  const a = lineIds(before, sa, ignore, ids);
  const b = lineIds(after, sb, ignore, ids);

  // The lines equal at the start and the end are set aside before the diff.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  const found = myersPairs(n, m, (i, j) => a[head + i] === b[head + j], cap);
  const pairs = found ? found.pairs.map(([i, j]) => [head + i, head + j]) : [];

  // Between two lines paired, the lines left over on either side are one chunk.
  const at = (text: string, s: number[], i: number) => (i < s.length ? s[i] : text.length);
  const chunks: DiffChunk[] = [];
  let i = head;
  let j = head;
  for (const [pi, pj] of [...pairs, [a.length - tail, b.length - tail]]) {
    if (pi > i || pj > j)
      chunks.push({
        fromA: at(before, sa, i),
        toA: at(before, sa, pi),
        fromB: at(after, sb, j),
        toB: at(after, sb, pj),
      });
    i = pi + 1;
    j = pj + 1;
  }
  return { chunks, approximate: !found };
}
