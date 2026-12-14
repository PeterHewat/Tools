import { digest, hmac } from "@tools/bytes";
import type { HashAlgorithm } from "@tools/bytes";

export const MAX_FILE_BYTES = 64 * 1024 * 1024;

/** Every digest the app shows, in the order it shows them: SHA-1 last, as legacy. */
export const ALGORITHMS = [
  "SHA-256",
  "SHA-384",
  "SHA-512",
  "SHA-1",
] as const satisfies readonly HashAlgorithm[];

export type Digests = Record<HashAlgorithm, Uint8Array<ArrayBuffer>>;

export function hashBytes(
  bytes: Uint8Array<ArrayBuffer>,
  algorithm: HashAlgorithm,
  key?: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>> {
  return key === undefined ? digest(bytes, algorithm) : hmac(bytes, key, algorithm);
}

/** The bytes with every algorithm, or HMAC with each when there is a key. */
export async function hashAll(
  bytes: Uint8Array<ArrayBuffer>,
  key?: Uint8Array<ArrayBuffer>
): Promise<Digests> {
  const results = await Promise.all(ALGORITHMS.map((name) => hashBytes(bytes, name, key)));
  return Object.fromEntries(ALGORITHMS.map((name, i) => [name, results[i]])) as Digests;
}

/** A file's bytes; one too large is refused before it is read. */
export async function readFile(file: File): Promise<Uint8Array<ArrayBuffer>> {
  if (file.size > MAX_FILE_BYTES)
    throw new Error(
      "Files must be 64 MiB or smaller. Web Crypto reads the whole file into memory."
    );
  return new Uint8Array(await file.arrayBuffer());
}

const HEX_LENGTHS: Record<number, HashAlgorithm> = {
  40: "SHA-1",
  64: "SHA-256",
  96: "SHA-384",
  128: "SHA-512",
};

/**
 * The digests written in a line, with the algorithm when it is named: `sha256:…`, `sha256-…` (an
 * integrity attribute, which may list several), `SHA256 (file) = …`, or sha256sum's `…  file`.
 */
function digestsIn(line: string): { value: string; name: HashAlgorithm }[] {
  const named = (bits: string, value: string) => {
    const name = ALGORITHMS.find((a) => a === `SHA-${bits}`);
    return name ? [{ name, value }] : [];
  };
  const tagged = /^sha-?(\d+) ?\(.*\) ?= ?([\da-f]+)$/i.exec(line);
  if (tagged) return named(tagged[1], tagged[2]);
  const prefixed = [...line.matchAll(/(?:^|[\s"'])sha-?(1|256|384|512)[:=-]\s*([\w+/]+={0,2})/gi)];
  if (prefixed.length) return prefixed.flatMap((m) => named(m[1], m[2]));
  const sum = /^\\?([\da-f]+)\s+\*?\S/i.exec(line);
  const name = sum && HEX_LENGTHS[sum[1].length];
  return sum && name ? [{ name, value: sum[1] }] : [];
}

/**
 * Which algorithm an expected digest matches: hex in either case or Base64, on its own or as
 * checksum files and integrity attributes write it (`digestsIn`).
 */
export function matchDigest(
  expected: string,
  digests: Digests,
  encode: { hex: (b: Uint8Array) => string; base64: (b: Uint8Array) => string }
): HashAlgorithm | undefined {
  const is = (value: string, name: HashAlgorithm) =>
    value.toLowerCase() === encode.hex(digests[name]) || value === encode.base64(digests[name]);
  const value = expected.replace(/\s+/g, "");
  if (!value) return undefined;
  return (
    ALGORITHMS.find((name) => is(value, name)) ??
    digestsIn(expected.trim()).find((d) => is(d.value, d.name))?.name
  );
}
