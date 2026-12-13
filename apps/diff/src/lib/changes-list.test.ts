import { describe, expect, test } from "bun:test";
import { parse, type JsonNode } from "@tools/json-core";
import { compareJson } from "./json-compare.js";
import {
  LIST_LIMIT,
  changePath,
  changesText,
  formatPath,
  inOrder,
  shownNote,
  valueText,
} from "./changes-list.js";

function root(text: string): JsonNode {
  const r = parse(text);
  if (!r.ok) throw new Error(r.message);
  return r.root;
}

const changesOf = (a: string, b: string) => inOrder(compareJson(root(a), root(b)).changes);

describe("order", () => {
  test("After's order, removals after their nearest sibling kept in After", () => {
    const a = '{"a": 1, "gone": 2, "b": 3, "c": 4}';
    const b = '{"c": 5, "a": 1, "new": 0, "b": 3}';
    const order = changesOf(a, b).map((c) => `${c.kind} ${changePath(c, "js")}`);
    // "gone" was after "a", which After keeps: it is placed after "a", before "new".
    expect(order).toEqual(["changed c", "removed gone", "added new"]);
  });

  test("a removal with no kept sibling before it goes first in its parent", () => {
    const order = changesOf("[9, 1, 2]", "[1, 2, 3]").map((c) => c.kind);
    expect(order).toEqual(["removed", "added"]);
  });
});

describe("paths", () => {
  test("in the chosen style, the root named, both paths when they differ", () => {
    expect(formatPath([], "js")).toBe("(root)");
    expect(formatPath([], "pointer")).toBe("(root)");
    expect(formatPath(["data", "items", 3, "id"], "js")).toBe("data.items[3].id");
    expect(formatPath(["data", "items", 3, "id"], "pointer")).toBe("/data/items/3/id");
    const [moved] = changesOf('["x", {"id": 1}]', '[{"id": 2}]').filter(
      (c) => c.kind === "changed"
    );
    expect(moved).toBeUndefined();
    const [change] = changesOf('["x", "y", {"id": 1}]', '["y", {"id": 2}]').filter(
      (c) => c.kind === "changed"
    );
    expect(changePath(change, "js")).toBe("[2].id → [1].id");
  });
});

describe("values", () => {
  test("a scalar as written, a container summarised", () => {
    const text = '{"a": 1.50, "b": [1, 2], "c": {"x": 1, "x": 2, "y": 3}, "d": []}';
    const r = root(text);
    if (r.kind !== "object") throw new Error();
    const [a, b, c, d] = r.members.map((m) => valueText(m.value, text));
    expect([a, b, c, d]).toEqual(["1.50", "array, 2 items", "object, 2 keys", "array, 0 items"]);
    expect(valueText(null, text)).toBe("");
  });
});

describe("the card", () => {
  test("cut at 1,000, saying so", () => {
    expect(shownNote(LIST_LIMIT)).toBeNull();
    expect(shownNote(4210)).toBe("Showing 1,000 of 4,210");
  });

  test("Copy changes as tab-separated lines", () => {
    const before = '{"a": 1, "b": "x", "c": {"d": 1}}';
    const after = '{"a": 2, "c": {"d": 1}, "e": [1]}';
    expect(changesText(changesOf(before, after), before, after, "pointer")).toBe(
      ["changed\t/a\t1\t2", 'removed\t/b\t"x"\t', "added\t/e\t\tarray, 1 item"].join("\n")
    );
  });
});
