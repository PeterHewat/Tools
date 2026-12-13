import { expect, test } from "bun:test";
import { toHex } from "@tools/bytes";
import { hashForms, notAnInfohash, readBare, readUrn, readV2 } from "./infohash.js";

const V1 = "c12fe1c06bba254a9dc9f519b335aa7c1367a88a";
const V1_32 = "YEX6DQDLXISUVHOJ6UM3GNNKPQJWPKEK";
const V2 = "d8dd32ac93357c368556af3ac1d95c9d76bd0dff6fa9833ecdac3d53134efabb";

test("reads each bare form", () => {
  expect(toHex(readBare(V1).hashes.v1!)).toBe(V1);
  expect(readBare(V1.toUpperCase()).kind).toBe("v1 infohash (hex)");
  expect(toHex(readBare(V1_32).hashes.v1!)).toBe(V1);
  expect(readBare(V1_32.toLowerCase()).kind).toBe("v1 infohash (Base32)");
  expect(toHex(readBare(V2).hashes.v2!)).toBe(V2);
  expect(readBare("1220" + V2).kind).toBe("v2 infohash (multihash)");
  expect(toHex(readBare(`urn:btih:${V1_32}`).hashes.v1!)).toBe(V1);
  expect(toHex(readBare(`URN:BTMH:1220${V2}`).hashes.v2!)).toBe(V2);
  // White space anywhere is removed first.
  expect(toHex(readBare(` ${V1.slice(0, 20)}\n${V1.slice(20)} `).hashes.v1!)).toBe(V1);
});

test("both v1 forms of one hash give the same bytes and forms", () => {
  const forms = hashForms(readBare(V1).hashes);
  expect(forms.map((f) => f.value)).toEqual([V1, V1_32]);
  expect(hashForms(readBare(V1_32).hashes)).toEqual(forms);
});

test("v2 forms: hex, multihash and the 20-byte truncation", () => {
  expect(hashForms({ v2: readBare(V2).hashes.v2 }).map((f) => [f.label, f.value])).toEqual([
    ["v2 hex", V2],
    ["v2 multihash", "1220" + V2],
    ["v2 truncated", V2.slice(0, 40)],
  ]);
});

test("explains what is not an infohash, with the MD5 hint", () => {
  expect(() => readBare("abc")).toThrow("This has 3.");
  expect(notAnInfohash("d41d8cd98f00b204e9800998ecf8427e")).toContain("likely an MD5");
  expect(notAnInfohash("A".repeat(31))).not.toContain("MD5");
  expect(() => readBare(`urn:btmh:1114${V2}`)).toThrow("Only SHA-256 multihashes");
  expect(readUrn("urn:sha1:abc")).toBeUndefined();
  expect(readV2("1114" + V2)).toBe("Only SHA-256 multihashes (1220…) are BitTorrent v2.");
  expect(typeof readV2("xyz")).toBe("string");
  // A missing 1220 or a wrong length is a v2 hash mistyped, not another multihash.
  const typo = "A v2 infohash is 64 hex digits, or 1220 and 64 hex as a multihash.";
  expect(readV2(V2.slice(0, 63))).toBe(typo);
  expect(readV2(V2.slice(0, 40))).toBe(typo);
  expect(() => readBare(`urn:btmh:${V2}`)).toThrow("is 1220 and 64 hex digits");
});
