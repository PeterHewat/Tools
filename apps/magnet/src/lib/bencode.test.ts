import { expect, test } from "bun:test";
import { decode, get, MAX_DEPTH } from "./bencode.js";
import type { BDict } from "./bencode.js";
import { bencode, raw } from "./fixtures/encode.js";

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

test("reads every type and records each value's span", () => {
  const bytes = raw("d1:ai-42e1:bl3:xyzi0ee1:cd1:ddeee");
  const { root, problems, warnings } = decode(bytes);
  expect(problems).toEqual([]);
  expect(warnings).toEqual([]);
  expect(root).toMatchObject({ start: 0, end: bytes.length });
  expect(get(root, "a")).toMatchObject({ type: "int", value: -42, start: 4, end: 9 });
  const list = get(root, "b")!;
  expect(list).toMatchObject({ type: "list", start: 12, end: 22 });
  if (list.type !== "list") throw new Error();
  expect(text(bytes.subarray(list.items[0].start, list.items[0].end))).toBe("3:xyz");
  const nested = get(root, "c") as BDict;
  expect(text(bytes.subarray(nested.start, nested.end))).toBe("d1:ddee");
  expect(get(nested, "d")).toMatchObject({ type: "dict", start: 29, end: 31 });
  expect(get(root, "missing")).toBeUndefined();
});

test("each error names its byte offset", () => {
  const cases: [string, string][] = [
    ["l1:ae", "Not a torrent: expected a dictionary at byte 0."],
    ["d1:ai01ee", "Bad integer at byte 4."],
    ["d1:ai-0ee", "Bad integer at byte 4."],
    ["d1:aiee", "Bad integer at byte 4."],
    ["d1:ai12", "Bad integer at byte 4."],
    ["d1:a05:hellod", "Bad string length at byte 4."],
    ["d1:a9:abce", "String at byte 4 runs past the end."],
    ["di1e1:ae", "Dictionary key at byte 1 is not a string."],
    ["d1:axe", "Expected a value at byte 4."],
    ["d1:al", "Unexpected end of file at byte 5."],
    ["d1:a1:b", "Unexpected end of file at byte 7."],
  ];
  for (const [input, message] of cases) expect(() => decode(raw(input))).toThrow(message);
});

test("an integer past 2^53 − 1 names its key", () => {
  expect(decode(raw("d1:ai9007199254740991ee")).root.entries[0].value).toMatchObject({
    value: 9007199254740991,
  });
  expect(() => decode(raw("d13:creation datei9007199254740992ee"))).toThrow(
    "creation date is too large to read exactly."
  );
  expect(() => decode(raw("d1:ali-9007199254740992eee"))).toThrow(
    "The integer at byte 5 is too large to read exactly."
  );
});

test("a duplicate key spoils the metadata, not the reading", () => {
  const { root, problems } = decode(raw("d1:ai1e1:ai2ee"));
  expect(problems).toEqual(["Duplicate key a at byte 7."]);
  expect(get(root, "a")).toMatchObject({ value: 1 });
});

test("keys out of order and bytes after the root are warnings", () => {
  expect(decode(raw("d1:bi1e1:ai2e1:0i3ee")).warnings).toEqual([
    "Keys out of order at byte 7; the infohash is unaffected.",
  ]);
  expect(decode(raw("de\n\n")).warnings).toEqual([
    "2 bytes after the end of the torrent were ignored.",
  ]);
  // Keys are compared as bytes: "B" (0x42) sorts before "a" (0x61).
  expect(decode(bencode({ B: 1, a: 2 })).warnings).toEqual([]);
});

test("nesting is limited", () => {
  const nest = (n: number) => "d1:a" + "l".repeat(n) + "e".repeat(n) + "e";
  expect(() => decode(raw(nest(MAX_DEPTH - 1)))).not.toThrow();
  expect(() => decode(raw(nest(MAX_DEPTH)))).toThrow(`Nested deeper than ${MAX_DEPTH} at byte `);
});

test("keys stay bytes", () => {
  const key = new Uint8Array([0xff, 0x00]);
  const bytes = bencode({ x: 1 });
  const custom = new Uint8Array([...raw("d2:"), ...key, ...raw("i7ee")]);
  expect(decode(custom).root.entries[0].key).toBe("ÿ\u0000");
  expect(decode(bytes).root.entries[0].key).toBe("x");
});
