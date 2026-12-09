import { describe, expect, test } from "bun:test";
import { parse, type JsonNode } from "@tools/json-core";
import { canonicalNumber, compareJson, myersPairs, type JsonChange } from "./json-compare.js";

function root(text: string): JsonNode {
  const r = parse(text);
  if (!r.ok) throw new Error(r.message);
  return r.root;
}

const compare = (a: string, b: string, cap?: number) => compareJson(root(a), root(b), cap);

/** Kind and paths, in a form easy to read in a test. */
const brief = (changes: readonly JsonChange[]) =>
  changes.map((c) => `${c.kind} ${JSON.stringify(c.pathA)} ${JSON.stringify(c.pathB)}`).sort();

describe("values", () => {
  test("numbers as exact decimals", () => {
    expect(canonicalNumber("1.0")).toBe(canonicalNumber("1"));
    expect(canonicalNumber("1e0")).toBe(canonicalNumber("1"));
    expect(canonicalNumber("100")).toBe(canonicalNumber("1e2"));
    expect(canonicalNumber("0.50")).toBe(canonicalNumber("5E-1"));
    expect(canonicalNumber("-0")).toBe(canonicalNumber("0"));
    expect(canonicalNumber("0.000")).toBe("0");
    expect(canonicalNumber("9007199254740993")).not.toBe(canonicalNumber("9007199254740992"));
    expect(compare("[1.0, -0, 1e0]", "[1, 0, 1]").changes).toEqual([]);
    expect(compare("9007199254740993", "9007199254740992").changes).toHaveLength(1);
  });

  test("strings decoded", () => {
    expect(compare('"\\u00e9"', '"é"').changes).toEqual([]);
    expect(compare('"a"', '"b"').changes).toHaveLength(1);
  });

  test("NaN compares as the null the parser makes of it", () => {
    expect(compare("[NaN]", "[null]").changes).toEqual([]);
  });

  test("a type change is a change", () => {
    expect(brief(compare('{"a": 1}', '{"a": "1"}').changes)).toEqual(['changed ["a"] ["a"]']);
    expect(brief(compare('{"a": {}}', '{"a": []}').changes)).toEqual(['changed ["a"] ["a"]']);
  });
});

describe("objects", () => {
  test("key order is ignored, and fingerprints with it", () => {
    expect(compare('{"a": 1, "b": {"c": [1, 2]}}', '{"b": {"c": [1, 2]}, "a": 1}').changes).toEqual(
      []
    );
    // Moved inside an array, reordered keys still pair with their twin.
    expect(compare('[{"x": 1, "y": 2}, 5]', '[0, {"y": 2, "x": 1}, 5]').changes).toHaveLength(1);
  });

  test("null is not the same as missing", () => {
    expect(brief(compare('{"a": null}', "{}").changes)).toEqual(['removed ["a"] null']);
    expect(brief(compare("{}", '{"a": null}').changes)).toEqual(['added null ["a"]']);
  });

  test("a repeated key counts by its last value", () => {
    expect(compare('{"a": 1, "a": 2}', '{"a": 2}').changes).toEqual([]);
    expect(brief(compare('{"a": 2, "a": 1}', '{"a": 2}').changes)).toEqual(['changed ["a"] ["a"]']);
  });

  test("a value added or removed is one change however much it holds", () => {
    expect(compare('{"a": 1}', '{"a": 1, "b": {"c": [1, 2, 3]}}').changes).toHaveLength(1);
  });
});

describe("arrays", () => {
  test("an item inserted at the front is one addition", () => {
    const r = compare("[1, 2, 3, 4]", "[0, 1, 2, 3, 4]");
    expect(brief(r.changes)).toEqual(["added null [0]"]);
    expect(r.approximate).toBe(false);
  });

  test("an item removed from the middle, with paths that differ on each side after it", () => {
    const r = compare('["x", {"a": 1}, "y", {"b": 1}]', '[{"a": 1}, "y", {"b": 2}]');
    expect(brief(r.changes)).toEqual(['changed [3,"b"] [2,"b"]', "removed [0] null"]);
  });

  test("same-length runs of unpaired items are paired by position", () => {
    // Objects compared inside; scalars changed.
    expect(brief(compare('[0, {"a": 1, "b": 1}, 9]', '[0, {"a": 1, "b": 2}, 9]').changes)).toEqual([
      'changed [1,"b"] [1,"b"]',
    ]);
    expect(brief(compare("[0, 1, 2, 9]", '[0, "x", true, 9]').changes)).toEqual([
      "changed [1] [1]",
      "changed [2] [2]",
    ]);
  });

  test("runs of different lengths are added and removed whole", () => {
    expect(brief(compare("[0, 1, 2, 9]", '[0, "x", 9]').changes)).toEqual([
      "added null [1]",
      "removed [1] null",
      "removed [2] null",
    ]);
  });

  test("the cap is shared by every array of one comparison", () => {
    const one = "[1, 2, 3, 4, 5, 6]";
    const other = "[6, 5, 4, 3, 2, 1]";
    const alone = compare(one, other, 200);
    expect(alone.approximate).toBe(false);
    const many = compare(
      `[${one}, ${one}, ${one}, ${one}]`,
      `[${other}, ${other}, ${other}, ${other}]`,
      200
    );
    expect(many.approximate).toBe(true);
  });

  test("past the cost cap, items are paired in order and marked approximate", () => {
    const r = compare("[1, 2, 3, 4]", "[5, 6, 7]", 2);
    expect(r.approximate).toBe(true);
    expect(brief(r.changes)).toEqual([
      "changed [0] [0]",
      "changed [1] [1]",
      "changed [2] [2]",
      "removed [3] null",
    ]);
  });
});

describe("myersPairs", () => {
  test("the longest run of equal items", () => {
    const a = "abcabba";
    const b = "cbabac";
    const { pairs } = myersPairs(a.length, b.length, (i, j) => a[i] === b[j])!;
    expect(pairs).toHaveLength(4);
    for (const [i, j] of pairs) expect(a[i]).toBe(b[j]);
    expect(myersPairs(0, 3, () => false)?.pairs).toEqual([]);
  });

  test("its trace counts against the cap", () => {
    // Nothing in common: d reaches 3, keeping 1 + 3 + 5 + 7 numbers.
    expect(myersPairs(2, 2, () => false, 1_000)!.steps).toBeGreaterThan(16);
    expect(myersPairs(2, 2, () => false, 16)).toBeNull();
  });
});

describe("the root and depth", () => {
  test("a changed scalar at the root has an empty path", () => {
    const [change] = compare("1", "2").changes;
    expect(change.pathA).toEqual([]);
    expect(change.pathB).toEqual([]);
  });

  test("100,000 levels of nesting without overflow", () => {
    const deep = (v: string) => "[".repeat(100_000) + v + "]".repeat(100_000);
    const r = compare(deep("1"), deep("2"));
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].pathB).toHaveLength(100_000);
    expect(compare(deep("1"), deep("1.0")).changes).toEqual([]);
  });
});

describe("spans", () => {
  test("point at the right text in each side", () => {
    const a = '{"keep": 1, "gone": [1, 2], "x": "old"}';
    const b = '{"x": "new", "keep": 1, "new": true}';
    const { changes } = compare(a, b);
    const text = (c: JsonChange) => [
      c.spanA && a.slice(c.spanA.from, c.spanA.to),
      c.spanB && b.slice(c.spanB.from, c.spanB.to),
    ];
    expect(changes.map(text).sort()).toEqual(
      [
        ['"gone": [1, 2]', null],
        ['"old"', '"new"'],
        [null, '"new": true'],
      ].sort()
    );
  });
});
