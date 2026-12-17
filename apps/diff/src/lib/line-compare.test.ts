import { describe, expect, test } from "bun:test";
import { textChunks } from "@tools/editor/diff";
import {
  compareLines,
  ignoredText,
  ignoresAny,
  lineKey,
  NO_IGNORE,
  type Ignore,
} from "./line-compare.js";

const ALL: Ignore = { lineEndings: true, trailing: true, amount: true };
const only = (key: keyof Ignore): Ignore => ({ ...NO_IGNORE, [key]: true });

/** Each chunk as the text it covers on both sides. */
const shown = (before: string, after: string, ignore: Ignore) =>
  compareLines(before, after, ignore).chunks.map((c) => [
    before.slice(c.fromA, c.toA),
    after.slice(c.fromB, c.toB),
  ]);

describe("lineKey", () => {
  test("each setting takes out only its own whitespace", () => {
    expect(lineKey("a  b \t\r", only("lineEndings"))).toBe("a  b \t");
    expect(lineKey("a  b \t", only("trailing"))).toBe("a  b");
    // A carriage return is not trailing whitespace: line endings are their own setting.
    expect(lineKey("a \r", only("trailing"))).toBe("a \r");
    expect(lineKey("\t a  \t b  ", only("amount"))).toBe(" a b");
    expect(lineKey("a  b \r", ALL)).toBe("a b");
  });

  test("amount does not make whitespace equal to none", () => {
    expect(lineKey("ab", only("amount"))).not.toBe(lineKey("a b", only("amount")));
    expect(lineKey("  a", only("amount"))).not.toBe(lineKey("a", only("amount")));
  });
});

describe("ignoredText", () => {
  test("names what is ignored; amount stands for trailing too", () => {
    expect(ignoredText(only("lineEndings"))).toBe("line endings");
    expect(ignoredText({ ...NO_IGNORE, lineEndings: true, trailing: true })).toBe(
      "line endings and trailing whitespace"
    );
    expect(ignoredText({ ...NO_IGNORE, trailing: true, amount: true })).toBe(
      "amount of whitespace"
    );
    expect(ignoresAny(NO_IGNORE)).toBe(false);
    expect(ignoresAny(only("amount"))).toBe(true);
  });
});

describe("compareLines", () => {
  test("CRLF against LF is no change once line endings are ignored", () => {
    expect(shown("a\r\nb\r\n", "a\nb\n", only("lineEndings"))).toEqual([]);
    expect(shown("a\r\nb\r\n", "a\nb\n", NO_IGNORE)).toEqual([["a\r\nb\r\n", "a\nb\n"]]);
  });

  test("a real change among whitespace-only ones is the only chunk, in the texts' own offsets", () => {
    const before = "one  \r\ntwo\r\nthree\r\n";
    const after = "one\nTWO\nthree\n";
    expect(shown(before, after, ALL)).toEqual([["two\r\n", "TWO\n"]]);
  });

  test("added and removed lines, at the start, the middle and the end", () => {
    expect(shown("b\nc\n", "a\nb\nc\n", ALL)).toEqual([["", "a\n"]]);
    expect(shown("a\nb\nc\n", "a\nc\n", ALL)).toEqual([["b\n", ""]]);
    expect(shown("a\n", "a\nz\n", ALL)).toEqual([["", "z\n"]]);
  });

  test("the final line break is a line ending: a change unless line endings are ignored", () => {
    const trailing = only("trailing");
    // As the diff view has it: the last line gained a break.
    expect(shown("a\nb", "a\nb\nc", trailing)).toEqual([["b", "b\nc"]]);
    expect(shown("a\nb", "a\nb\n", trailing)).toEqual([["b", "b\n"]]);
    expect(shown("a\nb", "a\nb\nc", only("lineEndings"))).toEqual([["", "c"]]);
    expect(shown("a\nb", "a\nb\r\n", only("lineEndings"))).toEqual([]);
  });

  test("an empty side against text", () => {
    expect(shown("", "a\n", ALL)).toEqual([["", "a\n"]]);
    expect(shown("x", "", ALL)).toEqual([["x", ""]]);
    expect(shown("", "", ALL)).toEqual([]);
  });

  test("with nothing ignored it finds the same lines as the diff view", () => {
    const before = "one\ntwo\nthree\nfour\nfive\nsix\n";
    const after = "zero\none\nTWO\nthree\nfive\nsix\nseven\n";
    expect(compareLines(before, after, NO_IGNORE).chunks).toEqual(textChunks(before, after));
  });

  test("past the cost cap, what is left is one change and it says so", () => {
    const before = Array.from({ length: 200 }, (_, i) => `a${i}`).join("\n");
    const after = Array.from({ length: 200 }, (_, i) => `b${i}`).join("\n");
    const found = compareLines(`same\n${before}\nend`, `same\n${after}\nend`, ALL, 1000);
    expect(found.approximate).toBe(true);
    expect(found.chunks).toEqual([
      { fromA: 5, toA: 5 + before.length + 1, fromB: 5, toB: 5 + after.length + 1 },
    ]);
  });
});
