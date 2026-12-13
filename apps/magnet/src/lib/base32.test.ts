import { expect, test } from "bun:test";
import { fromBase32, toBase32 } from "./base32.js";

const VECTORS: [string, string][] = [
  ["", ""],
  ["f", "MY"],
  ["fo", "MZXQ"],
  ["foo", "MZXW6"],
  ["foob", "MZXW6YQ"],
  ["fooba", "MZXW6YTB"],
  ["foobar", "MZXW6YTBOI"],
];

test("encodes and decodes the RFC 4648 vectors, unpadded", () => {
  for (const [text, encoded] of VECTORS) {
    expect(toBase32(new TextEncoder().encode(text))).toBe(encoded);
    expect(new TextDecoder().decode(fromBase32(encoded))).toBe(text);
  }
});

test("reads either case and the padded form", () => {
  expect(new TextDecoder().decode(fromBase32("mzxw6ytboi"))).toBe("foobar");
  expect(new TextDecoder().decode(fromBase32("MZXW6YQ="))).toBe("foob");
});

test("rejects characters outside A–Z and 2–7, and impossible lengths", () => {
  for (const bad of ["MZXW1", "MZXW8", "MZ XW", "MZXW6Y!", "M"])
    expect(() => fromBase32(bad)).toThrow();
});

test("round trips every byte value", () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  expect(fromBase32(toBase32(bytes))).toEqual(bytes);
});
