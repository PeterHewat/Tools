import { fromHex, toHex } from "@tools/bytes";
import { fromBase32, toBase32 } from "./base32.js";

/** A torrent's infohashes: v1 is SHA-1 (20 bytes), v2 SHA-256 (32 bytes). */
export interface Hashes {
  v1?: Uint8Array;
  v2?: Uint8Array;
}

/** What a bare value was read as, for the input's note. */
export interface Bare {
  hashes: Hashes;
  kind: string;
}

const HEX40 = /^[\da-f]{40}$/i;
const HEX64 = /^[\da-f]{64}$/i;
const BASE32_32 = /^[a-z2-7]{32}$/i;
const MULTIHASH = /^1220[\da-f]{64}$/i;
/** A multihash of 32 bytes under another code: the length of a v2 one, not SHA-256. */
const OTHER_MULTIHASH = /^(?!1220)[\da-f]{4}[\da-f]{64}$/i;

/** The message for a value that is no infohash, with a hint when it looks like an MD5. */
export function notAnInfohash(value: string): string {
  let message = `An infohash is 40 hex or 32 Base32 characters (v1), or 64 hex (v2). This has ${value.length}.`;
  if (value.length === 32 && /[0189]/.test(value))
    message += " Base32 uses A–Z and 2–7; 32 hex digits is likely an MD5, not an infohash.";
  return message;
}

/** A v1 infohash in hex or Base32; undefined when it is neither. */
export function readV1(value: string): Uint8Array | undefined {
  if (HEX40.test(value)) return fromHex(value);
  if (BASE32_32.test(value)) return fromBase32(value);
  return undefined;
}

/** A v2 infohash as 64 hex or its SHA-256 multihash; an error message when it is neither. */
export function readV2(value: string): Uint8Array | string {
  if (HEX64.test(value)) return fromHex(value);
  if (MULTIHASH.test(value)) return fromHex(value.slice(4));
  if (OTHER_MULTIHASH.test(value)) return "Only SHA-256 multihashes (1220…) are BitTorrent v2.";
  return "A v2 infohash is 64 hex digits, or 1220 and 64 hex as a multihash.";
}

/** An `xt` value: `urn:btih:` and a v1 hash, or `urn:btmh:` and a v2 multihash. */
export function readUrn(value: string): { hashes: Hashes } | { error: string } | undefined {
  const scheme = value.slice(0, 9).toLowerCase();
  const rest = value.slice(9);
  if (scheme === "urn:btih:") {
    const v1 = readV1(rest);
    return v1 ? { hashes: { v1 } } : { error: notAnInfohash(rest) };
  }
  if (scheme === "urn:btmh:") {
    if (!MULTIHASH.test(rest))
      return {
        error: OTHER_MULTIHASH.test(rest)
          ? "Only SHA-256 multihashes (1220…) are BitTorrent v2."
          : "A v2 infohash in urn:btmh: is 1220 and 64 hex digits.",
      };
    return { hashes: { v2: fromHex(rest.slice(4)) } };
  }
  return undefined;
}

/** A value that is not a magnet link: an infohash in one of its forms, white space removed. */
export function readBare(input: string): Bare {
  const value = input.replace(/\s/g, "");
  if (/^urn:bt(?:ih|mh):/i.test(value)) {
    const read = readUrn(value)!;
    if ("error" in read) throw new Error(read.error);
    return {
      hashes: read.hashes,
      kind: read.hashes.v1 ? "urn:btih: v1 infohash" : "urn:btmh: v2 infohash",
    };
  }
  if (HEX40.test(value)) return { hashes: { v1: fromHex(value) }, kind: "v1 infohash (hex)" };
  if (BASE32_32.test(value))
    return { hashes: { v1: fromBase32(value) }, kind: "v1 infohash (Base32)" };
  if (HEX64.test(value)) return { hashes: { v2: fromHex(value) }, kind: "v2 infohash (hex)" };
  if (MULTIHASH.test(value))
    return { hashes: { v2: fromHex(value.slice(4)) }, kind: "v2 infohash (multihash)" };
  throw new Error(notAnInfohash(value));
}

export interface HashForm {
  id: string;
  label: string;
  value: string;
}

/** Every form the hashes take, each only where it applies. */
export function hashForms(hashes: Hashes): HashForm[] {
  const forms: HashForm[] = [];
  if (hashes.v1) {
    forms.push({ id: "v1-hex", label: "v1 hex", value: toHex(hashes.v1) });
    forms.push({ id: "v1-base32", label: "v1 Base32", value: toBase32(hashes.v1) });
  }
  if (hashes.v2) {
    forms.push({ id: "v2-hex", label: "v2 hex", value: toHex(hashes.v2) });
    forms.push({ id: "v2-multihash", label: "v2 multihash", value: "1220" + toHex(hashes.v2) });
    forms.push({
      id: "v2-truncated",
      label: "v2 truncated",
      value: toHex(hashes.v2.subarray(0, 20)),
    });
  }
  return forms;
}
