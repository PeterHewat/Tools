import { expect, test } from "bun:test";
import {
  buildMagnet,
  buildMinimal,
  checkFields,
  emptyFields,
  parseInput,
  parseMagnet,
  readSelectOnly,
  isSelected,
  selectionRanges,
  toggleSelectOnly,
} from "./magnet.js";
import type { Fields } from "./magnet.js";

const V1 = "c12fe1c06bba254a9dc9f519b335aa7c1367a88a";
const V1_32 = "YEX6DQDLXISUVHOJ6UM3GNNKPQJWPKEK";
const V2 = "d8dd32ac93357c368556af3ac1d95c9d76bd0dff6fa9833ecdac3d53134efabb";

/** Reads a link, checks its fields and builds it again. */
function rebuild(link: string, base32 = false): string {
  const checked = checkFields(parseMagnet(link).fields);
  expect(checked.errors).toEqual({});
  return buildMagnet(checked.magnet!, { base32 });
}

const fields = (link: string) => parseMagnet(link).fields;

test("reads the BEP 9 example: hash, name, tracker and peer", () => {
  const parsed = parseMagnet(
    `magnet:?xt=urn:btih:${V1}&dn=Ubuntu+24.04&tr=udp%3A%2F%2Ftracker.example%3A1337%2Fannounce&x.pe=10.0.0.1:6881`
  );
  expect(parsed.summary).toBe("Magnet link · 1 tracker");
  expect(parsed.fields).toMatchObject({
    v1: V1,
    name: "Ubuntu 24.04",
    trackers: "udp://tracker.example:1337/announce",
    peers: "10.0.0.1:6881",
  });
  expect(rebuild(`magnet:?xt=urn:btih:${V1}&dn=Ubuntu+24.04`)).toBe(
    `magnet:?xt=urn:btih:${V1}&dn=Ubuntu%2024.04`
  );
});

test("reads BEP 53's select-only, sorted and merged", () => {
  expect(fields(`magnet:?xt=urn:btih:${V1}&so=0,2,4,6-8`).selectOnly).toBe("0,2,4,6-8");
  expect(readSelectOnly("6-8, 0,4,5,2,7")).toBe("0,2,4-8");
  expect(readSelectOnly("1-3,2-6,10")).toBe("1-6,10");
  for (const bad of ["a", "3-1", "1,,2", "-1", "1-"])
    expect(readSelectOnly(bad)).toEqual({ error: "so must be indices like 0,2,4-6." });
  const ranges = selectionRanges("0,2,4-6");
  expect(ranges).toEqual([
    [0, 0],
    [2, 2],
    [4, 6],
  ]);
  expect([0, 1, 2, 3, 4, 5, 6, 7].filter((i) => isSelected(ranges, i))).toEqual([0, 2, 4, 5, 6]);
  expect(toggleSelectOnly("0,2,4-6", 3, true)).toBe("0,2-6");
  expect(toggleSelectOnly("0,2,4-6", 5, false)).toBe("0,2,4,6");
  expect(toggleSelectOnly("0", 0, false)).toBe("");
  expect(toggleSelectOnly("", 7, true)).toBe("7");
  // A huge range is split, never expanded.
  expect(toggleSelectOnly("0-5000000", 10, false)).toBe("0-9,11-5000000");
  // Kept as read when it is wrong, so the field can say so.
  const checked = checkFields(fields(`magnet:?xt=urn:btih:${V1}&so=4-1`));
  expect(checked.errors.selectOnly).toBe("so must be indices like 0,2,4-6.");
  expect(checked.magnet).toBeUndefined();
});

test("keys in any case and numbered; %3A in xt; v1 in Base32", () => {
  const f = fields(
    `MAGNET:?XT=urn%3Abtih%3A${V1_32}&TR.1=http%3A%2F%2Fa%2Fann&tr.2=http%3A%2F%2Fb%2Fann&Dn=x`
  );
  expect(f.v1).toBe(V1);
  expect(f.trackers).toBe("http://a/ann\nhttp://b/ann");
  expect(f.name).toBe("x");
  expect(rebuild(`magnet:?xt=urn:btih:${V1}`, true)).toBe(`magnet:?xt=urn:btih:${V1_32}`);
});

test("a raw + is a space in dn and kt only; %2B stays a plus", () => {
  const f = fields(`magnet:?xt=urn:btih:${V1}&dn=a+b%2Bc&kt=one+two%2Bthree&tr=http://t/a+b%2Bc`);
  expect(f.name).toBe("a b+c");
  expect(f.keywords).toBe("one two+three");
  expect(f.trackers).toBe("http://t/a+b+c");
  expect(rebuild(`magnet:?xt=urn:btih:${V1}&dn=a+b%2Bc&kt=one+two%2Bthree`)).toBe(
    `magnet:?xt=urn:btih:${V1}&dn=a%20b%2Bc&kt=one%20two%2Bthree`
  );
});

test("bad percent-encoding, bytes that are not UTF-8 and control characters are errors", () => {
  expect(() => parseMagnet(`magnet:?xt=urn:btih:${V1}&tr=http%3A%2F%2Fa%0Ahttp%3A%2F%2Fb`)).toThrow(
    "tr holds a line break or another control character."
  );
  expect(() => parseMagnet(`magnet:?xt=urn:btih:${V1}&dn=a%0Db`)).toThrow("dn holds a line break");
  expect(() => parseMagnet(`magnet:?xt=urn:btih:${V1}&tr=http://a/%4Gx`)).toThrow(
    "Bad percent-encoding in tr: %4G"
  );
  expect(() => parseMagnet(`magnet:?xt=urn:btih:${V1}&dn=%FF`)).toThrow(
    "dn is not valid UTF-8 after decoding."
  );
  // Characters outside ASCII pasted as they are (an IRI) are accepted.
  expect(fields(`magnet:?xt=urn:btih:${V1}&dn=café`).name).toBe("café");
});

test("the link's own shape", () => {
  expect(() => parseMagnet("magnet:xt=1")).toThrow("A magnet link starts magnet:?");
  expect(() => parseMagnet(`magnet:?xt=urn:btih:${V1}&dn`)).toThrow("Parameter 2 has no value.");
  expect(fields(`magnet:?&&xt=urn:btih:${V1}&`).v1).toBe(V1);
  const parsed = parseMagnet(`magnet:?xt=urn:btih:${V1}&dn=a#b`);
  expect(parsed.fields.name).toBe("a");
  expect(parsed.notes).toContain("Text after # was dropped; a # in a value is written %23.");
});

test("repeated and conflicting xt; hybrid", () => {
  expect(fields(`magnet:?xt=urn:btih:${V1}&xt=urn:btih:${V1_32}`).v1).toBe(V1);
  expect(() => parseMagnet(`magnet:?xt=urn:btih:${V1}&xt=urn:btih:${"0".repeat(40)}`)).toThrow(
    "Two different v1 infohashes; a magnet link names one torrent."
  );
  expect(() =>
    parseMagnet(`magnet:?xt=urn:btmh:1220${V2}&xt=urn:btmh:1220${"0".repeat(64)}`)
  ).toThrow("Two different v2 infohashes");
  const hybrid = parseMagnet(`magnet:?xt=urn:btmh:1220${V2}&xt=urn:btih:${V1}`);
  expect(hybrid.fields).toMatchObject({ v1: V1, v2: V2 });
  expect(hybrid.notes[0]).toContain("hybrid");
  // btih first, then btmh.
  expect(rebuild(`magnet:?xt=urn:btmh:1220${V2}&xt=urn:btih:${V1}`)).toBe(
    `magnet:?xt=urn:btih:${V1}&xt=urn:btmh:1220${V2}`
  );
  expect(() => parseMagnet(`magnet:?xt=urn:btmh:1114${V2}`)).toThrow(
    "Only SHA-256 multihashes (1220…) are BitTorrent v2."
  );
});

test("no infohash, a mutable torrent and other URNs", () => {
  expect(() => parseMagnet("magnet:?dn=x")).toThrow("No BitTorrent infohash in xt.");
  expect(() =>
    parseMagnet(
      "magnet:?xs=urn:btpk:8543d3e6115f0f98c944077a4493dcd543e49c739fd998550a1f614ab36ed63e"
    )
  ).toThrow("Mutable torrents (BEP 46)");
  const parsed = parseMagnet(`magnet:?xt=urn:sha1:ABC&xt=urn:btih:${V1}`);
  expect(parsed.fields.other).toBe("xt=urn:sha1:ABC");
  expect(parsed.notes).toContain("Kept urn:sha1 under other parameters.");
  expect(rebuild(`magnet:?xt=urn:sha1:ABC&xt=urn:btih:${V1}`)).toBe(
    `magnet:?xt=urn:btih:${V1}&xt=urn:sha1:ABC`
  );
});

test("a tracker split at an unescaped & is pointed out; unknown keys kept exactly as read", () => {
  const parsed = parseMagnet(`magnet:?xt=urn:btih:${V1}&tr=http://t/announce?a=1&uk=2&Zz=%41+b`);
  expect(parsed.notes).toContain("uk: a tracker URL with an unescaped & may have been split here.");
  expect(parsed.fields.other).toBe("uk=2\nZz=%41+b");
  expect(rebuild(`magnet:?xt=urn:btih:${V1}&Zz=%41+b&uk=2`)).toBe(
    `magnet:?xt=urn:btih:${V1}&Zz=%41+b&uk=2`
  );
});

test("repeats in lists are dropped and counted; first name and size kept", () => {
  const parsed = parseMagnet(
    `magnet:?xt=urn:btih:${V1}&tr=http://a/&tr=http://b/&tr=http://a/&dn=one&dn=two&xl=10&xl=20`
  );
  expect(parsed.fields.trackers).toBe("http://a/\nhttp://b/");
  expect(parsed.fields).toMatchObject({ name: "one", size: "10" });
  expect(parsed.notes).toEqual([
    "2 names; kept the first.",
    "2 sizes; kept the first.",
    "1 repeated tracker dropped.",
  ]);
});

test("one canonical order and full percent-encoding", () => {
  const link =
    `magnet:?so=1&kt=b+c&x.pe=[::1]:6881&as=http://as/&xs=http://xs/&ws=http://ws/f&tr=udp://t:1/` +
    `&xl=5&dn=n a&zz=1&xt=urn:btih:${V1}`;
  expect(rebuild(link)).toBe(
    `magnet:?xt=urn:btih:${V1}&dn=n%20a&xl=5&tr=udp%3A%2F%2Ft%3A1%2F&ws=http%3A%2F%2Fws%2Ff` +
      `&xs=http%3A%2F%2Fxs%2F&as=http%3A%2F%2Fas%2F&x.pe=[::1]:6881&kt=b%20c&so=1&zz=1`
  );
  expect(buildMinimal(checkFields(fields(link)).magnet!, { base32: false })).toBe(
    `magnet:?xt=urn:btih:${V1}`
  );
});

test("build, parse and build again is byte-for-byte stable, in both v1 encodings", () => {
  const links = [
    `magnet:?xt=urn:btih:${V1}`,
    `magnet:?xt=urn:btmh:1220${V2}&dn=%F0%9F%8C%8D%20%2B%25`,
    `magnet:?xt=urn:btih:${V1_32}&xt=urn:btmh:1220${V2}&tr=wss://t/?a=1%26b&kt=x+y&so=0,2-3`,
    `magnet:?xt=urn:btih:${V1}&xt=urn:ed2k:abc&x.pe=host.example:80&Q=%zz`,
    `magnet:?xt=urn:btih:${V1}&dn=a%23b%26c%3Dd&ws=https://w/é`,
  ];
  for (const link of links)
    for (const base32 of [false, true]) {
      const once = rebuild(link, base32);
      expect(rebuild(once, base32)).toBe(once);
      expect(rebuild(rebuild(once, !base32), base32)).toBe(once);
    }
});

test("fields: normalised when valid, an error beside each that is not", () => {
  const input: Fields = {
    ...emptyFields(),
    v1: ` ${V1_32.toLowerCase()} `,
    v2: "1220" + V2.toUpperCase(),
    size: "6114656256",
    trackers: "\nudp://a:1/\n\nftp://b/\n",
    peers: "a.example:6881\n[2001:db8::1]:1",
  };
  const checked = checkFields(input);
  expect(checked.errors).toEqual({});
  expect(checked.fields).toMatchObject({ v1: V1, v2: V2 });
  expect(checked.warnings.trackers).toBe("Few clients know ftp:");
  expect(checked.magnet!.trackers).toEqual(["udp://a:1/", "ftp://b/"]);

  const bad = checkFields({
    ...emptyFields(),
    v1: "abc",
    v2: "xyz",
    size: "012",
    trackers: "http://ok/\nnot a url",
    webSeeds: "udp://a/",
    peers: "host:0",
    other: "dn=x\nnovalue\na=b c",
  });
  expect(bad.errors).toEqual({
    v1: "A v1 infohash is 40 hex or 32 Base32 characters.",
    v2: "A v2 infohash is 64 hex digits, or 1220 and 64 hex as a multihash.",
    size: "Size is whole bytes, like 1048576.",
    trackers: "Line 2 is not a URL.",
    webSeeds: "Line 1 is not an http or https URL.",
    peers: "Line 1 is not host:port.",
    other: "Line 1: dn has its own field.",
  });
  expect(bad.magnet).toBeUndefined();
  expect(checkFields(emptyFields()).errors.v1).toBe("Enter a v1 or v2 infohash.");
  expect(checkFields({ ...emptyFields(), v1: V1, size: "9007199254740992" }).errors.size).toBe(
    "Size is whole bytes, like 1048576."
  );
  expect(checkFields({ ...emptyFields(), v1: V1, other: "novalue" }).errors.other).toBe(
    "Line 1 needs key=value."
  );
  expect(checkFields({ ...emptyFields(), v1: V1, other: "a=b c" }).errors.other).toBe(
    "Line 1: write a space, & or # as %20, %26 or %23."
  );
  expect(checkFields({ ...emptyFields(), v1: V1, other: `xt=urn:btih:${V1}` }).errors.other).toBe(
    "Line 1: xt has its own field."
  );
  // An xt line kept as another parameter must read back: one that does not decode is refused.
  expect(checkFields({ ...emptyFields(), v1: V1, other: "xt=%ZZ" }).errors.other).toBe(
    "Line 1: xt cannot be read back: Bad percent-encoding in xt: %ZZ"
  );
  expect(checkFields({ ...emptyFields(), v1: V1, other: "xt=urn:ed2k:abc" }).errors).toEqual({});
});

test("empty list values are skipped, not counted", () => {
  const parsed = parseMagnet(`magnet:?xt=urn:btih:${V1}&tr=&tr=http://a/&ws=&ws=`);
  expect(parsed.fields.trackers).toBe("http://a/");
  expect(parsed.fields.webSeeds).toBe("");
  expect(parsed.summary).toBe("Magnet link · 1 tracker");
  expect(parsed.notes).toEqual([]);
});

test("a lone surrogate in a link is an error naming its key", () => {
  expect(() => parseMagnet(`magnet:?xt=urn:btih:${V1}&dn=a\uD800`)).toThrow(
    "dn: Text contains an unpaired UTF-16 surrogate."
  );
});

test("typed text that would not read back is an error in its field", () => {
  const checked = checkFields({
    ...emptyFields(),
    v1: V1,
    name: "a\tb",
    trackers: "http://ok/\nhttp://exa\tmple.com/ann",
    webSeeds: "https://a/\u0001",
    sources: "\n\nhttp://a/\u007f",
    acceptable: "x\uDC00",
    keywords: "one tw\u0002o",
  });
  expect(checked.errors).toEqual({
    name: "Name holds a tab or another control character.",
    trackers: "Line 2 holds a tab or another control character.",
    webSeeds: "Line 1 holds a tab or another control character.",
    sources: "Line 3 holds a tab or another control character.",
    acceptable: "Line 1 holds an unpaired UTF-16 surrogate.",
    keywords: "Keywords hold a tab or another control character.",
  });
  expect(checkFields({ ...emptyFields(), v1: V1, name: "a\uD800" }).errors).toEqual({
    name: "Name holds an unpaired UTF-16 surrogate.",
  });
  // A tab between keywords only separates them.
  expect(checkFields({ ...emptyFields(), v1: V1, keywords: "one\ttwo" }).magnet!.keywords).toEqual([
    "one",
    "two",
  ]);
});

test("the input: a link, a bare hash, or nothing", () => {
  expect(parseInput("  ")).toBeUndefined();
  expect(parseInput(V1_32)).toMatchObject({ summary: "v1 infohash (Base32)", fields: { v1: V1 } });
  expect(parseInput(`Magnet:?xt=urn:btih:${V1}`)!.fields.v1).toBe(V1);
  expect(() => parseInput("d41d8cd98f00b204e9800998ecf8427e")).toThrow("likely an MD5");
});

test("a link copied from a page's source, with &amp; for each &, keeps its name and trackers", () => {
  const link = `magnet:?xt=urn:btih:${"a".repeat(40)}&amp;dn=Name&amp;tr=https%3A%2F%2Ft.example%2Fa`;
  const { fields, notes } = parseMagnet(link);
  expect(fields.name).toBe("Name");
  expect(fields.trackers).toBe("https://t.example/a");
  expect(notes.join(" ")).toContain("&amp;");
});
