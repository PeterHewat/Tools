import { decodeBytes, encodeBytes, fromUrl, toUrl } from "@tools/bytes";
import type { ByteFormat } from "@tools/bytes";

export type Format = ByteFormat | "url";

/** The formats in the order they are shown. */
export const FORMATS: readonly Format[] = ["text", "url", "base64", "base64url", "hex"];

export function readValue(value: string, format: Format): Uint8Array<ArrayBuffer> {
  return format === "url" ? fromUrl(value) : decodeBytes(value, format);
}

/** Hex as byte pairs separated by spaces, which hex input also accepts. */
export function writeValue(bytes: Uint8Array, format: Format): string {
  if (format === "url") return toUrl(bytes);
  if (format === "hex") return encodeBytes(bytes, "hex").replace(/(..)(?!$)/g, "$1 ");
  return encodeBytes(bytes, format);
}

/** Every format written from the bytes; null where they cannot be (text that is not UTF-8). */
export function writeAll(bytes: Uint8Array): Record<Format, string | null> {
  const all = {} as Record<Format, string | null>;
  for (const format of FORMATS) {
    try {
      all[format] = writeValue(bytes, format);
    } catch {
      all[format] = null;
    }
  }
  return all;
}
