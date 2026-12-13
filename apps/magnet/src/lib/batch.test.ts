import { expect, test } from "bun:test";
import { convert, MAX_FILES, MAX_LINES, overLimits, readLines, torrentSource } from "./batch.js";
import type { Source } from "./batch.js";
import { bencode, raw } from "./fixtures/encode.js";
import { emptyFields } from "./magnet.js";
import { readTorrent } from "./torrent.js";

const V1 = "c12fe1c06bba254a9dc9f519b335aa7c1367a88a";
const V1_32 = "YEX6DQDLXISUVHOJ6UM3GNNKPQJWPKEK";
const V2 = "d8dd32ac93357c368556af3ac1d95c9d76bd0dff6fa9833ecdac3d53134efabb";
const prefs = { base32: false };

test("lines first, then files, in order; errors by line number and file name", () => {
  const { sources, over } = readLines(`${V1}\n\nnope\n  \nmagnet:?xt=urn:btmh:1220${V2}&dn=x\n`);
  expect(over).toBe(0);
  const files: Source[] = [
    { label: "a.torrent", fields: { ...emptyFields(), v1: V1_32, name: "a" } },
    { label: "ubuntu.torrent", error: "Bad integer at byte 1204." },
  ];
  expect(convert([...sources, ...files], "link", prefs)).toEqual({
    lines: [
      `magnet:?xt=urn:btih:${V1}`,
      `magnet:?xt=urn:btmh:1220${V2}&dn=x`,
      `magnet:?xt=urn:btih:${V1}&dn=a`,
    ],
    errors: [
      "Line 3: An infohash is 40 hex or 32 Base32 characters (v1), or 64 hex (v2). This has 4.",
      "ubuntu.torrent: Bad integer at byte 1204.",
    ],
  });
});

test("each output", () => {
  const { sources } = readLines(`${V1}\nmagnet:?xt=urn:btmh:1220${V2}&dn=x`);
  expect(convert(sources, "minimal", { base32: true }).lines).toEqual([
    `magnet:?xt=urn:btih:${V1_32}`,
    `magnet:?xt=urn:btmh:1220${V2}`,
  ]);
  expect(convert(sources, "v1-hex", prefs)).toEqual({
    lines: [V1],
    errors: ["Line 2: v2 only; it has no v1 infohash."],
  });
  expect(convert(sources, "v1-base32", prefs).lines).toEqual([V1_32]);
  expect(convert(sources, "v2-hex", prefs)).toEqual({
    lines: [V2],
    errors: ["Line 1: v1 only; it has no v2 infohash."],
  });
});

test("a link whose fields do not check gives the first field's error", () => {
  const { sources } = readLines(`magnet:?xt=urn:btih:${V1}&xl=-1`);
  expect(convert(sources, "link", prefs).errors).toEqual([
    "Line 1: Size is whole bytes, like 1048576.",
  ]);
});

test("lines past the limit are counted, not read", () => {
  const text = Array.from({ length: MAX_LINES + 1200 }, () => V1).join("\n\n");
  const { sources, over } = readLines(text);
  expect(sources.length).toBe(MAX_LINES);
  expect(sources.at(-1)!.label).toBe(`Line ${MAX_LINES * 2 - 1}`);
  expect(over).toBe(1200);
  expect(overLimits(over, 0)).toEqual(["1,200 lines over the limit were not read."]);
  expect(overLimits(1, 3)).toEqual([
    "1 line over the limit was not read.",
    "3 files over the limit were not read.",
  ]);
  expect(MAX_FILES).toBe(500);
});

test("a torrent whose metadata cannot be trusted gives its error, not a link", async () => {
  const bytes = raw("d4:infod6:lengthi1e6:lengthi2e4:name1:a12:piece lengthi16384e6:pieces0:ee");
  const t = await readTorrent(bytes as Uint8Array<ArrayBuffer>);
  expect(convert([torrentSource("dup.torrent", t)], "link", prefs)).toEqual({
    lines: [],
    errors: [
      "dup.torrent: Duplicate key length at byte 19. The infohash is of the bytes as they are.",
    ],
  });
});

test("a torrent's name with a control character is its error", async () => {
  const info = { length: 1, name: "a\tb", "piece length": 16384, pieces: new Uint8Array(20) };
  const t = await readTorrent(bencode({ info }) as Uint8Array<ArrayBuffer>);
  const source = torrentSource("tab.torrent", t);
  expect(source.fields!.name).toBe("a\tb");
  expect(convert([source], "link", prefs).errors).toEqual([
    "tab.torrent: Name holds a tab or another control character.",
  ]);
});
