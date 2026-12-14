import { expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import { toBase64, toHex, utf8 } from "@tools/bytes";
import { hashAll, matchDigest, MAX_FILE_BYTES, readFile } from "./hash.js";

const encode = { hex: toHex, base64: toBase64 };

test("every algorithm at once, plain or keyed", async () => {
  const bytes = utf8("abc");
  const plain = await hashAll(bytes);
  expect(toHex(plain["SHA-256"])).toBe(createHash("sha256").update("abc").digest("hex"));
  expect(toHex(plain["SHA-384"])).toBe(createHash("sha384").update("abc").digest("hex"));
  expect(toHex(plain["SHA-512"])).toBe(createHash("sha512").update("abc").digest("hex"));
  expect(toHex(plain["SHA-1"])).toBe(createHash("sha1").update("abc").digest("hex"));
  const keyed = await hashAll(bytes, utf8("key"));
  expect(toHex(keyed["SHA-512"])).toBe(createHmac("sha512", "key").update("abc").digest("hex"));
});

test("files keep their binary bytes and one too large is refused before it is read", async () => {
  const bytes = new Uint8Array([0, 255, 13, 10]);
  expect([...(await readFile(new File([bytes], "binary")))]).toEqual([...bytes]);
  const file = {
    size: MAX_FILE_BYTES + 1,
    arrayBuffer: () => {
      throw new Error("must not read");
    },
  } as unknown as File;
  await expect(readFile(file)).rejects.toThrow("64 MiB");
});

test("an expected digest names the algorithm it matches, hex in any case or Base64", async () => {
  const digests = await hashAll(utf8("abc"));
  const sha384 = toHex(digests["SHA-384"]);
  expect(matchDigest(sha384.toUpperCase(), digests, encode)).toBe("SHA-384");
  expect(matchDigest(" " + sha384.slice(0, 40) + "\n" + sha384.slice(40), digests, encode)).toBe(
    "SHA-384"
  );
  expect(matchDigest(toBase64(digests["SHA-1"]), digests, encode)).toBe("SHA-1");
  expect(matchDigest(toBase64(digests["SHA-1"]).toLowerCase(), digests, encode)).toBeUndefined();
  expect(matchDigest("", digests, encode)).toBeUndefined();
});

test("an expected digest is read from a checksum line, a prefix or an integrity attribute", async () => {
  const digests = await hashAll(utf8("abc"));
  const sha256 = toHex(digests["SHA-256"]);
  const sha1 = toHex(digests["SHA-1"]);
  const integrity = "sha384-" + toBase64(digests["SHA-384"]);
  const match = (text: string) => matchDigest(text, digests, encode);
  expect(match(`${sha256}  my file.zip`)).toBe("SHA-256");
  expect(match(`${sha1} *abc.bin`)).toBe("SHA-1");
  expect(match(`SHA256 (my file.zip) = ${sha256}`)).toBe("SHA-256");
  expect(match(`sha256:${sha256}`)).toBe("SHA-256");
  expect(match(`SHA-1: ${sha1}`)).toBe("SHA-1");
  expect(match(integrity)).toBe("SHA-384");
  expect(match(`sha512-AAAA ${integrity}`)).toBe("SHA-384");
  // Named as another algorithm than the one it is a digest of, or cut short.
  expect(match(`sha512:${sha256}`)).toBeUndefined();
  expect(match(`${sha256.slice(2)}  my file.zip`)).toBeUndefined();
});
