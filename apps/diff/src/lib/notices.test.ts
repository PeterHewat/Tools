import { describe, expect, test } from "bun:test";
import { causes, notice } from "./notices.js";

const NFC = "café";
const NFD = "café";

describe("notice", () => {
  test("identical texts", () => {
    expect(notice("a\r\n", "a\r\n")).toBe("No differences");
    expect(notice("", "")).toBe("No differences");
  });

  test("a real difference says nothing", () => {
    expect(notice("a", "b")).toBeNull();
    expect(notice("a\n\n", "a")).toBeNull();
    expect(notice("a b", "ab")).toBeNull();
  });

  test("each cause alone", () => {
    expect(notice("﻿a", "a")).toBe("Only the byte-order mark differs: Before starts with a BOM.");
    expect(notice("a\r\nb\r\n", "a\nb\n")).toBe(
      "Only the line endings differ: Before uses CRLF, After uses LF."
    );
    expect(notice("a\nb", "a\nb\n")).toBe(
      "Only the final line break differs: After ends with a line break."
    );
    expect(notice("a  \nb\t\n", "a\nb\n")).toBe(
      "Only the trailing whitespace differs: Before has trailing whitespace on 2 lines."
    );
    expect(notice(NFC, NFD)).toBe(
      "Same text in a different Unicode normalisation: Before is NFC, After is NFD."
    );
  });

  test("several together, named in the fixed order", () => {
    expect(notice("﻿a\r\nb\r\n", "a\nb\n")).toBe(
      "Only the byte-order mark and line endings differ: Before starts with a BOM and uses CRLF, After uses LF."
    );
    expect(causes("﻿a \r\n" + NFD, "a\n" + NFC + "\n")).toEqual([
      "bom",
      "lineEndings",
      "finalBreak",
      "trailing",
      "normalisation",
    ]);
    expect(notice("a \r\n" + NFC, "a\n" + NFD)).toBe(
      "Only the line endings, trailing whitespace and Unicode normalisation differ: Before uses CRLF, has trailing whitespace on 1 line and is NFC, After uses LF and is NFD."
    );
  });

  test("a BOM before a line break or alone is not taken for trailing whitespace", () => {
    expect(notice("﻿\nabc", "\nabc")).toBe(
      "Only the byte-order mark differs: Before starts with a BOM."
    );
    expect(notice("﻿", "")).toBe("Only the byte-order mark differs: Before starts with a BOM.");
    expect(notice("﻿ \n", "\n")).toBe(
      "Only the byte-order mark and trailing whitespace differ: Before starts with a BOM and has trailing whitespace on 1 line."
    );
  });

  test("mixed line endings", () => {
    expect(notice("a\r\nb\nc\n", "a\nb\nc\n")).toBe(
      "Only the line endings differ: Before has mixed line endings, After uses LF."
    );
  });

  test("NFC and NFD named only when each side is entirely that form", () => {
    // Before holds both forms, so it is neither.
    expect(notice(NFC + NFD, NFC + NFC)).toBe("Same text in a different Unicode normalisation.");
  });

  test("a line break that is only the final one is not a line-ending difference", () => {
    expect(notice("a\r\n", "a")).toBe(
      "Only the final line break differs: Before ends with a line break."
    );
  });
});
