/**
 * A small bencode encoder for the tests: torrents are made in the test from plain values. Keys
 * are written in the order given, so a test can write them out of order on purpose.
 */
export type Bencodable =
  number | string | Uint8Array | Bencodable[] | { [key: string]: Bencodable };

const text = (value: string) => new TextEncoder().encode(value);

export function bencode(value: Bencodable): Uint8Array {
  const parts: Uint8Array[] = [];
  const write = (v: Bencodable) => {
    if (typeof v === "number") parts.push(text(`i${v}e`));
    else if (typeof v === "string") write(text(v));
    else if (v instanceof Uint8Array) parts.push(text(`${v.length}:`), v);
    else if (Array.isArray(v)) {
      parts.push(text("l"));
      v.forEach(write);
      parts.push(text("e"));
    } else {
      parts.push(text("d"));
      for (const [key, item] of Object.entries(v)) {
        write(key);
        write(item);
      }
      parts.push(text("e"));
    }
  };
  write(value);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Bytes joined, for raw torrents a test writes by hand. */
export const raw = (value: string): Uint8Array => Uint8Array.from(value, (c) => c.charCodeAt(0));
