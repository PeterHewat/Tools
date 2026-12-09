import { describe, expect, test } from "bun:test";
import {
  MAX_SIDE,
  languageFromName,
  languageFromText,
  readSideBytes,
  readSideFile,
  sizeMessage,
  utf8Length,
} from "./files.js";

const bytes = (...values: number[]) => new Uint8Array(values);
const utf8 = (text: string) => new TextEncoder().encode(text);

describe("readSideBytes", () => {
  test("valid UTF-8, with and without a byte-order mark kept", () => {
    expect(readSideBytes("a.txt", utf8("héllo\r\n"))).toEqual({ ok: true, text: "héllo\r\n" });
    expect(readSideBytes("a.txt", bytes(0xef, 0xbb, 0xbf, 0x61))).toEqual({
      ok: true,
      text: "﻿a",
    });
  });

  test("bytes that are not UTF-8, or a NUL, are not text", () => {
    const message = "photo.png is not text: Diff compares UTF-8 text.";
    expect(readSideBytes("photo.png", bytes(0x89, 0x50, 0xff))).toEqual({ ok: false, message });
    expect(readSideBytes("photo.png", bytes(0x61, 0x00, 0x62))).toEqual({ ok: false, message });
  });

  test("a UTF-16 byte-order mark says so by name", () => {
    for (const bom of [bytes(0xff, 0xfe, 0x61, 0x00), bytes(0xfe, 0xff, 0x00, 0x61)]) {
      expect(readSideBytes("notes.txt", bom)).toEqual({
        ok: false,
        message: "notes.txt is UTF-16 text: Diff compares UTF-8 text. Save it as UTF-8 first.",
      });
    }
  });
});

describe("the size cap", () => {
  test("a file over 10 MiB is refused before it is read", async () => {
    const file = { name: "big.log", size: MAX_SIDE + 1, arrayBuffer: () => Promise.reject() };
    expect(await readSideFile(file as unknown as File)).toEqual({
      ok: false,
      message: sizeMessage("big.log"),
    });
    expect(sizeMessage("big.log")).toBe("big.log is too large: Diff compares up to 10 MiB a side.");
  });

  test("a file at the cap is read", async () => {
    const file = new File(["{}"], "a.json");
    expect(await readSideFile(file)).toEqual({ ok: true, text: "{}", language: "json" });
  });

  test("UTF-8 length counts bytes, surrogate pairs as four", () => {
    expect(utf8Length("aé€😀")).toBe(1 + 2 + 3 + 4);
    expect(utf8Length("")).toBe(0);
  });
});

describe("language", () => {
  test("from the file's extension", () => {
    for (const name of ["a.json", "b.JSONC", "c.json5", "d.geojson", "app.webmanifest"]) {
      expect(languageFromName(name)).toBe("json");
    }
    for (const name of ["a.xml", "b.svg", "c.xsd", "d.xsl", "Info.plist", "index.html"]) {
      expect(languageFromName(name)).toBe("xml");
    }
    expect(languageFromName("notes.txt")).toBe(undefined);
    expect(languageFromName("json")).toBe(undefined);
  });

  test("otherwise from the first character that is not a space", () => {
    expect(languageFromText('  \n {"a": 1}')).toBe("json");
    expect(languageFromText("[1]")).toBe("json");
    expect(languageFromText("﻿<svg/>")).toBe("xml");
    expect(languageFromText("hello")).toBeNull();
    expect(languageFromText("")).toBeNull();
  });

  test("an opened file takes its extension's language, else its text's", async () => {
    expect(await readSideFile(new File(["<a/>"], "x.txt"))).toEqual({
      ok: true,
      text: "<a/>",
      language: "xml",
    });
    expect(await readSideFile(new File(["{}"], "x.svg"))).toMatchObject({ language: "xml" });
  });
});
