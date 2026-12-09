/**
 * The comparison as a git-style unified diff with one name: `--- a/<name>`, `+++ b/<name>`, then
 * `@@` hunks with three lines of context, and `\ No newline at end of file` where a side does not
 * end in a line break. Built from the two texts and the view's chunks, which are the texts' real
 * differences (lines outside them are equal), so the patch is always correct, if not always
 * minimal. Header and `@@` lines end in LF; content lines keep their own endings.
 */
import type { DiffChunk } from "@tools/editor/diff";

const CONTEXT = 3;
const NO_NEWLINE = "\\ No newline at end of file\n";

/** Lines with their endings; the empty text has none, and no empty line follows a final break. */
const linesOf = (text: string) => (text ? text.split(/(?<=\n)/) : []);

/** Offsets where each line starts. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

const ESCAPES: Record<string, string> = {
  '"': '\\"',
  "\\": "\\\\",
  "\t": "\\t",
  "\n": "\\n",
  "\r": "\\r",
};

/** What git C-quotes in a file name: a quote, a backslash and the control characters. */
// oxlint-disable-next-line no-control-regex
const QUOTED = /["\\\u0000-\u001f\u007f]/g;

/**
 * A file name in the header as git writes it: C-quoted when it holds a quote, a backslash or a
 * control character, and ended by a tab when it holds a space, without which `patch` would stop
 * the name at the space.
 */
function header(prefix: string, name: string): string {
  // `search` ignores the flag's lastIndex, so the one expression serves both.
  if (name.search(QUOTED) >= 0) {
    const quoted = (prefix + name).replace(
      QUOTED,
      (c) => ESCAPES[c] ?? `\\${c.charCodeAt(0).toString(8).padStart(3, "0")}`
    );
    return `"${quoted}"`;
  }
  return prefix + name + (name.includes(" ") ? "\t" : "");
}

/** Index of the line an offset starts (one past the end counts as a line after the last). */
function lineIndex(starts: readonly number[], length: number, offset: number): number {
  if (offset > length) return starts.length;
  let lo = 0;
  let hi = starts.length;
  // The number of line starts at or before the offset, less one.
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= offset) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

interface Range {
  a1: number;
  a2: number;
  b1: number;
  b2: number;
}

const range = (count: number, start: number) =>
  count === 1 ? `${start + 1}` : `${count === 0 ? start : start + 1},${count}`;

export function unifiedPatch(
  before: string,
  after: string,
  name: string,
  chunks: readonly DiffChunk[]
): string {
  if (!chunks.length) return "";
  const a = linesOf(before);
  const b = linesOf(after);
  const startsA = lineStarts(before);
  const startsB = lineStarts(after);
  const ranges: Range[] = chunks.map((c) => ({
    a1: Math.min(lineIndex(startsA, before.length, c.fromA), a.length),
    a2: Math.min(lineIndex(startsA, before.length, c.toA), a.length),
    b1: Math.min(lineIndex(startsB, after.length, c.fromB), b.length),
    b2: Math.min(lineIndex(startsB, after.length, c.toB), b.length),
  }));

  const out: string[] = [`--- ${header("a/", name)}\n`, `+++ ${header("b/", name)}\n`];
  const line = (prefix: string, text: string) =>
    out.push(prefix + text + (text.endsWith("\n") ? "" : "\n" + NO_NEWLINE));

  for (let i = 0; i < ranges.length;) {
    // Chunks whose context would touch go in one hunk.
    let j = i;
    while (j + 1 < ranges.length && ranges[j + 1].a1 - ranges[j].a2 <= 2 * CONTEXT) j++;
    const first = ranges[i];
    const last = ranges[j];
    const startA = Math.max(0, first.a1 - CONTEXT);
    const endA = Math.min(a.length, last.a2 + CONTEXT);
    const startB = first.b1 - (first.a1 - startA);
    const endB = last.b2 + (endA - last.a2);
    out.push(`@@ -${range(endA - startA, startA)} +${range(endB - startB, startB)} @@\n`);
    let at = startA;
    for (let k = i; k <= j; k++) {
      const r = ranges[k];
      for (; at < r.a1; at++) line(" ", a[at]);
      for (let n = r.a1; n < r.a2; n++) line("-", a[n]);
      for (let n = r.b1; n < r.b2; n++) line("+", b[n]);
      at = r.a2;
    }
    for (; at < endA; at++) line(" ", a[at]);
    i = j + 1;
  }
  return out.join("");
}
