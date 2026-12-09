/**
 * Reading a file for one side: the size cap, UTF-8 only (fatal, byte-order mark kept), no NUL,
 * a UTF-16 byte-order mark named, and the language from the extension or the text.
 */
import { textFromBytes } from "@tools/bytes";
import type { Language } from "@tools/editor";

/** The most a side holds, by file and by paste alike: 10 MiB of UTF-8. */
export const MAX_SIDE = 10 * 1024 * 1024;

export type SideFile =
  { ok: true; text: string; language: Language } | { ok: false; message: string };

export const sizeMessage = (what: string) =>
  `${what} is too large: Diff compares up to 10 MiB a side.`;

/** The text of a file's bytes, or why it is not one Diff compares. */
export function readSideBytes(
  name: string,
  bytes: Uint8Array
): { ok: true; text: string } | { ok: false; message: string } {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    return {
      ok: false,
      message: `${name} is UTF-16 text: Diff compares UTF-8 text. Save it as UTF-8 first.`,
    };
  }
  const notText = { ok: false as const, message: `${name} is not text: Diff compares UTF-8 text.` };
  if (bytes.includes(0)) return notText;
  try {
    return { ok: true, text: textFromBytes(bytes) };
  } catch {
    return notText;
  }
}

export async function readSideFile(file: File): Promise<SideFile> {
  if (file.size > MAX_SIDE) return { ok: false, message: sizeMessage(file.name) };
  const read = readSideBytes(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!read.ok) return read;
  const language = languageFromName(file.name);
  return {
    ok: true,
    text: read.text,
    language: language === undefined ? languageFromText(read.text) : language,
  };
}

const JSON_NAMES = /\.(json|jsonc|json5|geojson|webmanifest)$/i;
const XML_NAMES = /\.(xml|svg|xsd|xsl|plist|html)$/i;

/** The language a file's extension says; undefined when it says nothing. */
export function languageFromName(name: string): Language | undefined {
  if (JSON_NAMES.test(name)) return "json";
  if (XML_NAMES.test(name)) return "xml";
  return undefined;
}

/** From the first character that is not a space (or a byte-order mark): `{` `[` JSON, `<` XML. */
export function languageFromText(text: string): Language {
  const first = /[^\s﻿]/.exec(text)?.[0];
  return first === "{" || first === "[" ? "json" : first === "<" ? "xml" : null;
}

/** Bytes the text takes as UTF-8, without encoding it. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}
