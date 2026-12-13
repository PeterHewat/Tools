import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { toHex } from "@tools/bytes";
import { bencode, raw } from "./fixtures/encode.js";
import type { Bencodable } from "./fixtures/encode.js";
import { buildMagnet, checkFields } from "./magnet.js";
import { readTorrent, torrentFields, TOO_LARGE } from "./torrent.js";

const sha1 = (bytes: Uint8Array) => createHash("sha1").update(bytes).digest("hex");
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const PIECE = 16384;
const pieces = (n: number) => new Uint8Array(20 * n).fill(7);
const root32 = (fill: number) => new Uint8Array(32).fill(fill);

async function read(value: Bencodable) {
  return readTorrent(bencode(value) as Uint8Array<ArrayBuffer>);
}

const V1_INFO = { length: 40000, name: "file.bin", "piece length": PIECE, pieces: pieces(3) };

test("v1 single file: the hash is of the info bytes, the card's fields read", async () => {
  const t = await read({
    announce: "udp://tracker.example:1337/announce",
    comment: "a comment",
    "created by": "maker 1.0",
    "creation date": 1700000000,
    info: { ...V1_INFO, source: "SRC" },
    "url-list": "https://seed.example/file.bin",
  });
  expect(t.version).toBe("v1");
  expect(toHex(t.hashes.v1!)).toBe(sha1(bencode({ ...V1_INFO, source: "SRC" })));
  expect(t.hashes.v2).toBeUndefined();
  expect(t).toMatchObject({
    name: "file.bin",
    size: 40000,
    pieceLength: PIECE,
    pieceCount: 3,
    private: false,
    trackers: [["udp://tracker.example:1337/announce"]],
    webSeeds: ["https://seed.example/file.bin"],
    createdBy: "maker 1.0",
    creationDate: "2023-11-14 22:13:20 UTC",
    comment: "a comment",
    source: "SRC",
    warnings: [],
  });
  expect(t.files).toEqual([
    { index: 0, path: "file.bin", size: 40000, padding: false, notUtf8: false },
  ]);
  expect(torrentFields(t)).toMatchObject({
    v1: toHex(t.hashes.v1!),
    v2: "",
    name: "file.bin",
    size: "",
    trackers: "udp://tracker.example:1337/announce",
    webSeeds: "https://seed.example/file.bin",
  });
});

test("v1 with BEP 47 and BitComet padding: numbered as so counts, left out of the size", async () => {
  const t = await read({
    "announce-list": [
      ["http://a/ann", "http://b/ann"],
      ["http://a/ann", "udp://c/"],
    ],
    info: {
      files: [
        { length: 10000, path: ["dir", "one.txt"] },
        { attr: "p", length: 6384, path: [".pad", "6384"] },
        { length: 16384, path: ["dir", "two.txt"] },
        { length: 100, path: ["_____padding_file_0_if you see this file, please update"] },
        { attr: "x", length: 5, path: ["three.txt"] },
      ],
      name: "pack",
      "piece length": PIECE,
      pieces: pieces(3),
    },
  });
  expect(t.files.map((f) => [f.index, f.path, f.padding])).toEqual([
    [0, "dir/one.txt", false],
    [1, ".pad/6384", true],
    [2, "dir/two.txt", false],
    [3, "_____padding_file_0_if you see this file, please update", true],
    [4, "three.txt", false],
  ]);
  expect(t.size).toBe(10000 + 16384 + 5);
  expect(t.warnings).toEqual([]);
  expect(t.trackers).toEqual([
    ["http://a/ann", "http://b/ann"],
    ["http://a/ann", "udp://c/"],
  ]);
  expect(torrentFields(t).trackers).toBe("http://a/ann\nhttp://b/ann\nudp://c/");
});

const V2_INFO = {
  "file tree": {
    "a.bin": { "": { length: 100, "pieces root": root32(1) } },
    dir: { "b.bin": { "": { length: 40000, "pieces root": root32(2) } } },
  },
  "meta version": 2,
  name: "v2",
  "piece length": PIECE,
};
const LAYERS = { [String.fromCharCode(...root32(2))]: new Uint8Array(32 * 3) };

test("v2: SHA-256 of the info bytes; files in tree order; piece count per file", async () => {
  // Keys of piece layers are 32 raw bytes: the encoder writes a string's characters as UTF-8,
  // so the tree's roots are bytes below 0x80.
  const t = await read({ info: V2_INFO, "piece layers": LAYERS });
  expect(t.version).toBe("v2");
  expect(t.hashes.v1).toBeUndefined();
  expect(toHex(t.hashes.v2!)).toBe(sha256(bencode(V2_INFO)));
  expect(t.files.map((f) => [f.index, f.path, f.size])).toEqual([
    [0, "a.bin", 100],
    [1, "dir/b.bin", 40000],
  ]);
  expect(t.pieceCount).toBe(1 + 3);
  expect(t.warnings).toEqual([]);
});

test("v2: a file larger than a piece needs its piece layer, of the right length", async () => {
  expect((await read({ info: V2_INFO })).warnings).toEqual([
    "dir/b.bin has no piece layers entry.",
  ]);
  const short = { [String.fromCharCode(...root32(2))]: new Uint8Array(32) };
  expect((await read({ info: V2_INFO, "piece layers": short })).warnings).toEqual([
    "dir/b.bin's piece layer is the wrong length.",
  ]);
  const odd = { ...V2_INFO, "piece length": 10000 };
  expect((await read({ info: odd, "piece layers": LAYERS })).warnings).toContain(
    "A v2 piece length must be a power of two of at least 16 KiB."
  );
});

test("hybrid: both hashes of the same bytes; the v1 list numbers the files", async () => {
  const info: Record<string, Bencodable> = {
    "file tree": V2_INFO["file tree"],
    files: [
      { length: 100, path: ["a.bin"] },
      { attr: "p", length: PIECE - 100, path: [".pad", String(PIECE - 100)] },
      { length: 40000, path: ["dir", "b.bin"] },
    ],
    "meta version": 2,
    name: "v2",
    "piece length": PIECE,
    pieces: pieces(4),
  };
  const t = await read({ info, "piece layers": LAYERS });
  expect(t.version).toBe("hybrid");
  expect(toHex(t.hashes.v1!)).toBe(sha1(bencode(info)));
  expect(toHex(t.hashes.v2!)).toBe(sha256(bencode(info)));
  expect(t.files.map((f) => f.index + " " + f.path)).toEqual([
    "0 a.bin",
    "1 .pad/16284",
    "2 dir/b.bin",
  ]);
  expect(t.pieceCount).toBe(4);
  expect(t.warnings).toEqual([]);
  const differ = { ...info, files: [{ length: 100, path: ["a.bin"] }], pieces: pieces(1) };
  expect((await read({ info: differ, "piece layers": LAYERS })).warnings).toContain(
    "The v1 file list and the v2 file tree disagree."
  );
});

test("private only when it is exactly i1e", async () => {
  const yes = await read({ info: { ...V1_INFO, private: 1 } });
  expect(yes.private).toBe(true);
  expect(yes.warnings).toEqual([
    "Private: clients use only its trackers, so a link without trackers finds no peers.",
  ]);
  const zero = await read({ info: { ...V1_INFO, private: 0 } });
  expect(zero.private).toBe(false);
  expect(zero.warnings).toEqual(["private is i0e, not i1e; read as not private."]);
  expect((await read({ info: { ...V1_INFO, private: "1" } })).warnings).toEqual([
    "private is 1:1, not i1e; read as not private.",
  ]);
});

test("a creation date in milliseconds shows its integer and a warning", async () => {
  const t = await read({ "creation date": 1700000000000, info: V1_INFO });
  expect(t.creationDate).toBe("1700000000000");
  expect(t.warnings).toEqual(["creation date is out of range; it may be in milliseconds."]);
  expect((await read({ "creation date": -1, info: V1_INFO })).creationDate).toBe("-1");
});

test("names: .utf-8 first, then UTF-8, then the torrent's encoding, then � marked", async () => {
  const gbk = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]);
  const legacy = await read({
    encoding: "GBK",
    info: {
      files: [{ length: 1, path: [gbk] }],
      name: gbk,
      "piece length": PIECE,
      pieces: pieces(1),
    },
  });
  expect(legacy.name).toBe("你好");
  expect(legacy.files[0]).toMatchObject({ path: "你好", notUtf8: false });
  const preferred = await read({ info: { ...V1_INFO, "name.utf-8": "café", name: gbk } });
  expect(preferred.name).toBe("café");
  const bad = await read({
    info: {
      files: [{ length: 1, path: [gbk] }],
      name: "n",
      "piece length": PIECE,
      pieces: pieces(1),
    },
  });
  expect(bad.files[0].notUtf8).toBe(true);
  expect(bad.files[0].path).toContain("\ufffd");
});

test("keys out of order: the hash follows the file's bytes, not a re-encoding", async () => {
  const unsorted = { pieces: pieces(3), name: "file.bin", length: 40000, "piece length": PIECE };
  const t = await read({ info: unsorted });
  expect(toHex(t.hashes.v1!)).toBe(sha1(bencode(unsorted)));
  expect(toHex(t.hashes.v1!)).not.toBe(sha1(bencode(V1_INFO)));
  expect(t.warnings[0]).toMatch(/^Keys out of order at byte \d+; the infohash is unaffected\.$/);
});

test("missing required keys and an unknown meta version are warnings; the hash stands", async () => {
  const bare = await read({ info: { name: "x" } });
  expect(bare.version).toBe("v1");
  expect(bare.hashes.v1).toBeDefined();
  expect(bare.warnings).toContain("A v1 torrent needs pieces, and length or files, in info.");
  const three = await read({ info: { ...V1_INFO, "meta version": 3 } });
  expect(three.warnings).toContain("Unknown meta version 3.");
  expect(three.version).toBe("v1");
});

test("bad path parts are warned about", async () => {
  const t = await read({
    info: {
      files: [
        { length: 1, path: [] },
        { length: 1, path: ["..", "x"] },
        { length: 1, path: ["a/b"] },
        { length: 1, path: ["", "y"] },
        { length: 1, path: [5] },
      ],
      name: "n",
      "piece length": PIECE,
      pieces: pieces(1),
    },
  });
  expect(t.warnings).toEqual([
    "A file has an empty path.",
    // Said once for the first, with how many more there are.
    'Unsafe path part in ../x: "..". 2 more like it.',
    "A path part is not a string.",
  ]);
});

test("v1 pieces that do not match the size are warned about", async () => {
  const t = await read({ info: { ...V1_INFO, pieces: new Uint8Array(41) } });
  expect(t.warnings).toEqual([
    "pieces is 41 bytes, not a multiple of 20.",
    "pieces holds 2 hashes; the size and piece length need 3.",
  ]);
});

test("a duplicate key spoils the metadata, but the hash is still given", async () => {
  const bytes = raw("d4:infod6:lengthi1e6:lengthi2e4:name1:a12:piece lengthi16384e6:pieces0:ee");
  const t = await readTorrent(bytes as Uint8Array<ArrayBuffer>);
  expect(t.error).toBe(
    "Duplicate key length at byte 19. The infohash is of the bytes as they are."
  );
  expect(toHex(t.hashes.v1!)).toBe(sha1(bytes.subarray(7, bytes.length - 1)));
  expect(t.files).toEqual([]);
});

test("not a torrent, and too large", async () => {
  await expect(readTorrent(raw("d3:fooi1ee") as Uint8Array<ArrayBuffer>)).rejects.toThrow(
    "Not a torrent: it has no info dictionary."
  );
  await expect(readTorrent(raw("hello") as Uint8Array<ArrayBuffer>)).rejects.toThrow(
    "Not a torrent: expected a dictionary at byte 0."
  );
  await expect(readTorrent(new Uint8Array(64 * 1024 * 1024 + 1))).rejects.toThrow(TOO_LARGE);
});

const fixture = async (name: string) =>
  new Uint8Array(await Bun.file(new URL(`./fixtures/${name}`, import.meta.url)).arrayBuffer());

test("a real v1 torrent gives its published magnet link", async () => {
  const t = await readTorrent(await fixture("leaves.torrent"));
  expect(t.version).toBe("v1");
  expect(t.name).toBe("Leaves of Grass by Walt Whitman.epub");
  expect(t.size).toBe(362017);
  expect(t.pieceCount).toBe(23);
  const published =
    "magnet:?xt=urn:btih:d2474e86c95b19b8bcfdb92bc12c9d44667cfa36&dn=Leaves%20of%20Grass%20by%20Walt%20Whitman.epub";
  expect(t.trackers).toEqual([]);
  expect(buildMagnet(checkFields(torrentFields(t)).magnet!, { base32: false })).toBe(published);
});

test("libtorrent's hybrid test torrent gives both infohashes", async () => {
  const t = await readTorrent(await fixture("v2-hybrid.torrent"));
  expect(t.version).toBe("hybrid");
  expect(toHex(t.hashes.v1!)).toBe("514c76c1f27ec61ca8b37851bcd1cbf0b26cf120");
  expect(toHex(t.hashes.v2!)).toBe(
    "518fbaf39b37020c896e8768a967da6d76bbd5ef7a02c761021b65a72c6cfa11"
  );
  expect(t.warnings).toEqual([]);
  expect(t.files.some((f) => f.padding)).toBe(true);
});

test("a torrent of many files reads quickly and says each warning once, with a count", async () => {
  const count = 20_000;
  const tree: Record<string, Bencodable> = {};
  const layers: Record<string, Bencodable> = {};
  for (let i = 0; i < count; i++) {
    // Roots of ASCII bytes, so the encoder writes them as they are; every other file has a layer.
    const root = String(i).padStart(32, "r");
    tree[`f${String(i).padStart(6, "0")}`] = { "": { length: 40000, "pieces root": root } };
    if (i % 2) layers[root] = new Uint8Array(32 * 3);
  }
  const info = {
    "file tree": { "..": tree },
    "meta version": 2,
    name: "many",
    "piece length": PIECE,
  };
  const started = performance.now();
  const t = await read({ info, "piece layers": layers });
  expect(performance.now() - started).toBeLessThan(1500);
  expect(t.files.length).toBe(count);
  expect(t.warnings).toEqual([
    // The layers' keys, numbers padded with letters, are not in byte order.
    expect.stringMatching(/^Keys out of order at byte \d+; the infohash is unaffected\.$/),
    'Unsafe path part in ../f000000: "..". 19,999 more like it.',
    "../f000000 has no piece layers entry. 9,999 more like it.",
  ]);
});

test("keys out of order in many dictionaries are said once", async () => {
  const files = Array.from({ length: 300 }, (_, i) => ({ path: [`f${i}`], length: 1 }));
  const t = await read({ info: { files, name: "n", "piece length": PIECE, pieces: pieces(1) } });
  expect(t.warnings[0]).toMatch(
    /^Keys out of order in 300 dictionaries, first at byte \d+; the infohash is unaffected\.$/
  );
});

test("a single file whose name is not UTF-8 is marked in its row too", async () => {
  const t = await read({ info: { ...V1_INFO, name: new Uint8Array([0xff, 0xfe]) } });
  expect(t.nameNotUtf8).toBe(true);
  expect(t.files[0].notUtf8).toBe(true);
});
