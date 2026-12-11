import { describe, expect, test } from "bun:test";
import {
  countLine,
  exportLine,
  rowLine,
  saveFailureReason,
  storageLines,
  textBytes,
} from "./page.js";

describe("countLine", () => {
  test("singular, plural and grouped figures", () => {
    expect(countLine(0, 0)).toBe("0 words · 0 characters");
    expect(countLine(1, 1)).toBe("1 word · 1 character");
    expect(countLine(1234, 1_000_000)).toBe("1,234 words · 1,000,000 characters");
  });
});

describe("saveFailureReason", () => {
  test("a full store, anything else", () => {
    expect(saveFailureReason(new DOMException("full", "QuotaExceededError"))).toBe(
      "Storage is full"
    );
    expect(saveFailureReason(new DOMException("closed", "InvalidStateError"))).toBe(
      "Storage is not available"
    );
    expect(saveFailureReason(new Error("x"))).toBe("Storage is not available");
    expect(saveFailureReason(null)).toBe("Storage is not available");
  });
});

test("exportLine", () => {
  expect(exportLine(null)).toBe("Never exported");
  expect(exportLine("2026-11-02")).toBe("Last export 2026-11-02");
});

test("textBytes counts UTF-8 bytes of the text alone", () => {
  expect(textBytes([])).toBe(0);
  expect(textBytes([{ text: "abc" }, { text: "é" }, { text: "😀" }])).toBe(3 + 2 + 4);
});

describe("storageLines", () => {
  test("all three parts", () => {
    expect(storageLines({ usage: 4.2 * 1024 * 1024, notes: 2048, persisted: true })).toEqual([
      "This site stores 4.2 MB",
      "Notes take 2 KB",
      "Kept under storage pressure",
    ]);
    expect(storageLines({ usage: 10, notes: 0, persisted: false })).toEqual([
      "This site stores 10 B",
      "Notes take 0 B",
      "May be cleared under storage pressure",
    ]);
  });
  test("leaves out what the browser does not say", () => {
    expect(storageLines({ usage: null, notes: 5, persisted: null })).toEqual(["Notes take 5 B"]);
  });
});

describe("rowLine", () => {
  test("the first line of text, whitespace flattened", () => {
    expect(rowLine({ title: "Shop", text: "\n  milk\tand eggs\nbread" }, [])).toEqual({
      text: "milk and eggs",
      marks: [],
    });
  });
  test("skips the line that stands in for the title", () => {
    expect(rowLine({ title: "", text: "# Heading\n\nbody" }, [])).toEqual({
      text: "body",
      marks: [],
    });
    expect(rowLine({ title: "", text: "only" }, []).text).toBe("");
  });
  test("a snippet with marks while searching, the first line when only the title matches", () => {
    const hit = rowLine({ title: "x", text: "one two three" }, ["two"]);
    expect(hit.text).toBe("one two three");
    expect(hit.marks).toEqual([{ from: 4, to: 7 }]);
    expect(rowLine({ title: "two", text: "nothing" }, ["two"])).toEqual({
      text: "nothing",
      marks: [],
    });
  });
  test("a long line is cut without splitting a surrogate pair", () => {
    const line = "a".repeat(159) + "😀" + "b";
    const cut = rowLine({ title: "t", text: line }, []).text;
    expect(cut).toBe("a".repeat(159) + "…");
  });
});
