import { describe, expect, test } from "bun:test";
import { fromHex } from "@tools/bytes";
import {
  DerError,
  expect as expect_,
  kids,
  parseDer,
  readBitString,
  readBoolean,
  readInteger,
  readOid,
  readString,
  readTime,
  type DerWarning,
} from "./der.js";

const node = (hex: string, warnings: DerWarning[] = []) => parseDer(fromHex(hex), warnings).node;
const error = (run: () => unknown): DerError => {
  try {
    run();
  } catch (caught) {
    if (caught instanceof DerError) return caught;
    throw caught;
  }
  throw new Error("expected a DerError");
};

describe("parseDer", () => {
  test("reads a SEQUENCE and its children with offsets", () => {
    const seq = node("3006020101020102");
    expect(seq.tag).toBe(16);
    expect(seq.constructed).toBe(true);
    expect(seq.children!.map((child) => [child.start, child.header, child.end])).toEqual([
      [2, 2, 5],
      [5, 2, 8],
    ]);
  });
  test("reports bytes after the first value", () => {
    expect(parseDer(fromHex("0500ffff"), []).trailing).toBe(2);
  });
  test("a length that runs past the end fails at its byte", () => {
    const fault = error(() => node("300a0201"));
    expect(fault.message).toBe("length at byte 1 runs past the end (4 bytes)");
    expect(fault.at).toBe(1);
  });
  test("indefinite lengths and truncated tags fail", () => {
    expect(error(() => node("3080020101 0000".replace(" ", ""))).message).toBe(
      "indefinite length at byte 1"
    );
    expect(error(() => node("1f")).message).toBe("tag at byte 0 cannot be read");
    expect(error(() => node("30")).message).toBe("length at byte 1 cannot be read");
  });
  test("a length in a longer form than it needs is a warning", () => {
    const warnings: DerWarning[] = [];
    node("05810000".slice(0, 6), warnings);
    expect(warnings).toEqual([
      { at: 1, message: "length at byte 1 is in a longer form than it needs" },
    ]);
  });
  test("high tag numbers and context tags", () => {
    const tagged = node("bf8a3903020100");
    expect([tagged.cls, tagged.tag, tagged.constructed]).toEqual([2, 1337, true]);
  });
});

describe("readers", () => {
  test("INTEGER: any length, negative, needless leading byte", () => {
    expect(readInteger(node("020101"), []).value).toBe(1n);
    expect(readInteger(node("0202ff7f"), []).value).toBe(-129n);
    const big = readInteger(node("0209" + "00ffffffffffffffff"), []);
    expect(big.value).toBe(2n ** 64n - 1n);
    expect(big.hex).toBe("00ffffffffffffffff");
    const warnings: DerWarning[] = [];
    readInteger(node("02020001"), warnings);
    expect(warnings[0]!.message).toBe("INTEGER at byte 0 has a needless leading byte");
    expect(error(() => readInteger(node("0200"), [])).message).toBe("empty INTEGER at byte 0");
  });
  test("OBJECT IDENTIFIER", () => {
    expect(readOid(node("06092a864886f70d01010b"))).toBe("1.2.840.113549.1.1.11");
    expect(readOid(node("0603551d13"))).toBe("2.5.29.19");
    expect(readOid(node("06028837"))).toBe("2.999");
  });
  test("BIT STRING", () => {
    expect(readBitString(node("03020780"))).toEqual({ bytes: fromHex("80"), unused: 7 });
    expect(error(() => readBitString(node("03020880"))).message).toBe(
      "BIT STRING at byte 0 has 8 unused bits"
    );
  });
  test("BOOLEAN: FF is true; another non-zero byte is true with a warning", () => {
    expect(readBoolean(node("0101ff"), [])).toBe(true);
    expect(readBoolean(node("010100"), [])).toBe(false);
    const warnings: DerWarning[] = [];
    expect(readBoolean(node("010101"), warnings)).toBe(true);
    expect(warnings[0]!.message).toBe("BOOLEAN at byte 0 is not FF for true");
  });
  test("strings", () => {
    expect(readString(node("0c03e282ac"))).toEqual({ text: "€", kind: "UTF8String" });
    expect(readString(node("130141"))).toEqual({ text: "A", kind: "PrintableString" });
    expect(readString(node("1e0400410042"))).toEqual({ text: "AB", kind: "BMPString" });
    expect(readString(node("1c0400000041"))).toEqual({ text: "A", kind: "UniversalString" });
    expect(readString(node("1401e9"))).toEqual({
      text: "é",
      kind: "TeletexString",
      note: "TeletexString read as Latin-1",
    });
    expect(error(() => readString(node("0c01ff"))).message).toBe(
      "UTF8String at byte 0 is not valid UTF-8"
    );
  });
});

describe("shape", () => {
  test("SEQUENCE and SET must be constructed, other universal types must not", () => {
    expect(() => expect_(node("1000"), 16, "a SEQUENCE", 0)).toThrow(
      "SEQUENCE at byte 0 is not constructed"
    );
    expect(() => expect_(node("2203020101"), 2, "an INTEGER", 0)).toThrow(
      "INTEGER at byte 0 is constructed"
    );
    expect(() => kids(node("0400"))).toThrow("OCTET STRING at byte 0 is not constructed");
  });
  test("nesting past 64 levels is an error", () => {
    let hex = "0500";
    for (let i = 0; i < 70; i++) {
      const length = (hex.length / 2).toString(16).padStart(2, "0");
      hex = (hex.length / 2 < 0x80 ? "30" : "3081") + length + hex;
    }
    expect(error(() => node(hex)).message).toMatch(/nested too deeply$/);
  });
});

describe("readTime", () => {
  const time = (ascii: string, tag = 0x17, warnings: DerWarning[] = []) => {
    const bytes = new TextEncoder().encode(ascii);
    const hex =
      tag.toString(16).padStart(2, "0") +
      bytes.length.toString(16).padStart(2, "0") +
      Buffer.from(bytes).toString("hex");
    return readTime(node(hex), warnings);
  };
  test("UTCTime years 50 to 99 are 19xx, below 50 are 20xx", () => {
    expect(time("991231235959Z").ms).toBe(Date.UTC(1999, 11, 31, 23, 59, 59));
    expect(time("491231235959Z").ms).toBe(Date.UTC(2049, 11, 31, 23, 59, 59));
    expect(time("500101000000Z").ms).toBe(Date.UTC(1950, 0, 1));
  });
  test("UTCTime without seconds is read as :00, with a warning", () => {
    const warnings: DerWarning[] = [];
    expect(time("2501011200Z", 0x17, warnings).ms).toBe(Date.UTC(2025, 0, 1, 12));
    expect(warnings[0]!.message).toBe("UTCTime at byte 0 has no seconds (read as :00)");
  });
  test("GeneralizedTime years below 100 stay where they are", () => {
    const early = new Date(Date.UTC(2000, 0, 1));
    early.setUTCFullYear(50, 0, 1);
    expect(time("00500101000000Z", 0x18).ms).toBe(early.getTime());
  });
  test("UTCTime without Z fails", () => {
    expect(error(() => time("250101120000+0100")).message).toBe(
      "UTCTime at byte 0 does not end in Z"
    );
  });
  test("GeneralizedTime, warned before 2050, and the no-expiration value", () => {
    expect(time("20500101000000Z", 0x18).kind).toBe("GeneralizedTime");
    const warnings: DerWarning[] = [];
    time("20250101000000Z", 0x18, warnings);
    expect(warnings[0]!.message).toBe("GeneralizedTime at byte 0 for a year before 2050");
    expect(time("99991231235959Z", 0x18).noExpiry).toBe(true);
    expect(error(() => time("20251301000000Z", 0x18)).message).toBe(
      "GeneralizedTime at byte 0 is not a date"
    );
  });
});
