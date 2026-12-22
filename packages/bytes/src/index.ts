/** Byte formats shared by the apps and `@tools/ui`. No lossy text decoding. */
export type ByteFormat = "text" | "hex" | "base64" | "base64url";
export type HashAlgorithm = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  // TextEncoder replaces unpaired surrogates. Reject them instead of silently changing input.
  if (!text.isWellFormed()) throw new Error("Text contains an unpaired UTF-16 surrogate.");
  return new TextEncoder().encode(text);
}

export function textFromBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("These bytes are not valid UTF-8. Use hex or Base64 to inspect them.");
  }
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Hex, with spaces between bytes or groups of them. A space inside a pair is refused: "4 8" is two
 * cut bytes, not 48. A line may break anywhere.
 */
export function fromHex(value: string): Uint8Array<ArrayBuffer> {
  const groups = value.replace(/[\r\n]+/g, "").split(/\s+/);
  const text = groups.join("");
  if (!groups.every((group) => /^(?:[\da-f]{2})*$/i.test(group)))
    throw new Error("Hex needs complete pairs of 0–9 or A–F.");
  return Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16));
}

export function toBase64(bytes: Uint8Array, url = false): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const encoded = btoa(binary);
  return url ? encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : encoded;
}

export function fromBase64(value: string, url = false): Uint8Array<ArrayBuffer> {
  const text = url ? value : value.replace(/\s/g, "");
  const pattern = url ? /^[\w-]*$/ : /^[A-Za-z0-9+/]*={0,2}$/;
  if (
    !pattern.test(text) ||
    text.length % 4 === 1 ||
    (!url && text.includes("=") && text.length % 4 !== 0)
  )
    throw new Error(url ? "Invalid unpadded Base64url." : "Invalid Base64.");
  const raw = text.replace(/=+$/, "");
  const standard = raw.replace(/-/g, "+").replace(/_/g, "/");
  const decoded = Uint8Array.from(
    atob(standard + "=".repeat((4 - (standard.length % 4)) % 4)),
    (c) => c.charCodeAt(0)
  );
  if (toBase64(decoded, url).replace(/=+$/, "") !== raw)
    throw new Error("Invalid Base64 padding bits.");
  return decoded;
}

/** DER as a PEM block: its Base64 in lines of 64 between the armour, ending with a line break. */
export const toPem = (der: Uint8Array, label: string): string =>
  `-----BEGIN ${label}-----\n${toBase64(der).replace(/.{64}(?=.)/g, "$&\n")}\n-----END ${label}-----\n`;

let crcTable: Uint32Array | undefined;

/** CRC-32 (IEEE), as zip and PNG use it. */
export function crc32(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  const table = crcTable;
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Bytes that a URL component keeps as they are: what `encodeURIComponent` leaves alone. */
const UNRESERVED = /[A-Za-z0-9\-_.!~*'()]/;

/**
 * Percent-encodes bytes as a URL component. Bytes that are valid UTF-8 give exactly what
 * `encodeURIComponent` gives for their text; any other byte is written as %XX too.
 */
export function toUrl(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    const char = String.fromCharCode(byte);
    out +=
      byte < 0x80 && UNRESERVED.test(char)
        ? char
        : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

/** Reads a URL component: %XX is a byte, any other character its UTF-8 bytes; + stays a plus. */
export function fromUrl(value: string): Uint8Array<ArrayBuffer> {
  const bytes: number[] = [];
  for (let i = 0; i < value.length;) {
    if (value[i] === "%") {
      const pair = value.slice(i + 1, i + 3);
      if (!/^[\da-f]{2}$/i.test(pair))
        throw new Error(`A % must be followed by two hex digits (at character ${i + 1}).`);
      bytes.push(parseInt(pair, 16));
      i += 3;
      continue;
    }
    const next = value.indexOf("%", i);
    const end = next < 0 ? value.length : next;
    for (const byte of utf8(value.slice(i, end))) bytes.push(byte);
    i = end;
  }
  return Uint8Array.from(bytes);
}

export function decodeBytes(value: string, format: ByteFormat): Uint8Array<ArrayBuffer> {
  switch (format) {
    case "text":
      return utf8(value);
    case "hex":
      return fromHex(value);
    case "base64":
      return fromBase64(value);
    case "base64url":
      return fromBase64(value, true);
  }
}

export function encodeBytes(bytes: Uint8Array, format: ByteFormat): string {
  switch (format) {
    case "text":
      return textFromBytes(bytes);
    case "hex":
      return toHex(bytes);
    case "base64":
      return toBase64(bytes);
    case "base64url":
      return toBase64(bytes, true);
  }
}

export function webCrypto(): SubtleCrypto {
  if (!globalThis.crypto?.subtle)
    throw new Error("Web Crypto needs HTTPS or localhost in this browser.");
  return crypto.subtle;
}

export async function digest(
  bytes: Uint8Array<ArrayBuffer>,
  algorithm: HashAlgorithm
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await webCrypto().digest(algorithm, bytes));
}

export async function hmac(
  bytes: Uint8Array<ArrayBuffer>,
  key: Uint8Array<ArrayBuffer>,
  algorithm: HashAlgorithm
): Promise<Uint8Array<ArrayBuffer>> {
  if (!key.length) throw new Error("Enter a non-empty HMAC key.");
  const subtle = webCrypto();
  const imported = await subtle.importKey("raw", key, { name: "HMAC", hash: algorithm }, false, [
    "sign",
  ]);
  return new Uint8Array(await subtle.sign("HMAC", imported, bytes));
}
