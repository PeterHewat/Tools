import { describe, expect, test } from "bun:test";
import { textChunks } from "@tools/editor/diff";
import { unifiedPatch } from "./patch.js";

/** A small `patch`: applies each hunk to Before's lines, checking context and removals. */
function apply(before: string, patch: string): string {
  const a = before ? before.split(/(?<=\n)/) : [];
  const rows = patch.split("\n");
  // Every row ended in "\n"; the last split piece is empty.
  rows.pop();
  expect(rows[0].startsWith("--- a/")).toBe(true);
  expect(rows[1].startsWith("+++ b/")).toBe(true);
  const out: string[] = [];
  let at = 0;
  let k = 2;
  while (k < rows.length) {
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@$/.exec(rows[k++]);
    expect(head).not.toBeNull();
    const count = head![2] === undefined ? 1 : Number(head![2]);
    const start = count === 0 ? Number(head![1]) : Number(head![1]) - 1;
    while (at < start) out.push(a[at++]);
    while (k < rows.length && !rows[k].startsWith("@@")) {
      const row = rows[k++];
      let text = row.slice(1) + "\n";
      if (rows[k] === "\\ No newline at end of file") {
        text = text.slice(0, -1);
        k++;
      }
      if (row[0] === "+") out.push(text);
      else {
        expect(a[at]).toBe(text);
        if (row[0] === " ") out.push(text);
        at++;
      }
    }
  }
  while (at < a.length) out.push(a[at++]);
  return out.join("");
}

const roundTrip = (before: string, after: string) => {
  const patch = unifiedPatch(before, after, "text.txt", textChunks(before, after));
  expect(apply(before, patch)).toBe(after);
  return patch;
};

const lines = (n: number, f = (i: number) => `line ${i}`) =>
  Array.from({ length: n }, (_, i) => f(i) + "\n").join("");

describe("unifiedPatch", () => {
  test("nothing for equal texts", () => {
    expect(unifiedPatch("a\n", "a\n", "x", textChunks("a\n", "a\n"))).toBe("");
  });

  test("byte-equal to diff -u where the diff is unambiguous", () => {
    const before = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n";
    const after = "one\ntwo\nthree\nFOUR\nfive\nsix\nseven\neight\n";
    expect(roundTrip(before, after)).toBe(
      "--- a/text.txt\n+++ b/text.txt\n@@ -1,7 +1,7 @@\n one\n two\n three\n-four\n+FOUR\n five\n six\n seven\n"
    );
  });

  test("file names as git writes them, so patch and git apply both read them", () => {
    const heads = (name: string) =>
      unifiedPatch("a\n", "b\n", name, textChunks("a\n", "b\n")).split("\n").slice(0, 2);
    expect(heads("notes.txt")).toEqual(["--- a/notes.txt", "+++ b/notes.txt"]);
    // A space would end the name for patch; a tab after it keeps it whole.
    expect(heads("my notes.txt")).toEqual(["--- a/my notes.txt\t", "+++ b/my notes.txt\t"]);
    expect(heads('say "hi".txt')).toEqual(['--- "a/say \\"hi\\".txt"', '+++ "b/say \\"hi\\".txt"']);
    expect(heads("a\\b\u0001.txt")).toEqual(['--- "a/a\\\\b\\001.txt"', '+++ "b/a\\\\b\\001.txt"']);
  });

  test("empty sides", () => {
    expect(roundTrip("", "a\nb\n")).toBe(
      "--- a/text.txt\n+++ b/text.txt\n@@ -0,0 +1,2 @@\n+a\n+b\n"
    );
    expect(roundTrip("a\nb\n", "")).toBe(
      "--- a/text.txt\n+++ b/text.txt\n@@ -1,2 +0,0 @@\n-a\n-b\n"
    );
  });

  test("no final line break on either side", () => {
    expect(roundTrip("a\nb", "a\nc")).toBe(
      "--- a/text.txt\n+++ b/text.txt\n@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+c\n\\ No newline at end of file\n"
    );
    roundTrip("a\nb", "a\nb\n");
    roundTrip("a\nb\n", "a\nb");
    roundTrip("x\n", "x\ny");
    roundTrip("x", "");
  });

  test("CRLF lines keep their endings; headers end in LF", () => {
    const patch = roundTrip("a\r\nb\r\nc\r\n", "a\r\nB\r\nc\r\n");
    expect(patch).toContain("-b\r\n+B\r\n");
    expect(patch.startsWith("--- a/text.txt\n+++ b/text.txt\n@@ -1,3 +1,3 @@\n")).toBe(true);
    roundTrip("a\r\nb\r\n", "a\nb\n");
  });

  test("changes on the first and last lines, far apart, make two hunks", () => {
    const before = lines(30);
    const after = "first\n" + lines(30).split("\n").slice(1, 29).join("\n") + "\nlast\n";
    const patch = roundTrip(before, after);
    expect(patch.match(/^@@/gm)).toHaveLength(2);
  });

  test("changes close together share a hunk", () => {
    const before = lines(20);
    const after = lines(20, (i) => (i === 5 || i === 10 ? `changed ${i}` : `line ${i}`));
    expect(roundTrip(before, after).match(/^@@/gm)).toHaveLength(1);
  });

  test("inserted and removed runs, round trip", () => {
    roundTrip(lines(10), lines(3) + "new\nnew2\n" + lines(10).split("\n").slice(3).join("\n"));
    roundTrip(
      lines(12),
      lines(12, (i) => (i % 4 === 0 ? `x${i}` : `line ${i}`))
    );
    roundTrip("same\n", "same\n\n");
  });
});
