/** RFC 4648 Base32: uppercase, unpadded when written; either case, padding optional when read. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function toBase32(bytes: Uint8Array): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

export function fromBase32(value: string): Uint8Array<ArrayBuffer> {
  const text = value.replace(/=+$/, "").toUpperCase();
  if (!/^[A-Z2-7]*$/.test(text) || [1, 3, 6].includes(text.length % 8))
    throw new Error("Base32 uses A–Z and 2–7.");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    buffer = (buffer << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 255);
    }
    buffer &= (1 << bits) - 1;
  }
  if (buffer) throw new Error("Base32 has bits left over at its end.");
  return Uint8Array.from(bytes);
}
