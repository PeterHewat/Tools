import { describe, expect, test } from "bun:test";
import { findInText, MAX_MATCHES, replaceInText } from "./find.js";

describe("findInText", () => {
  test("finds every match in order, ignoring case unless asked", () => {
    expect(findInText("Id id ID", "id")).toEqual([0, 3, 6]);
    expect(findInText("Id id ID", "id", { matchCase: true })).toEqual([3]);
  });

  test("a letter that grows as it is lowered does not shift the matches after it", () => {
    expect(findInText("İ needle É", "NEEDLE")).toEqual([2]);
    expect(findInText("İ needle É", "é")).toEqual([9]);
  });

  test("does not overlap, and an empty query finds nothing", () => {
    expect(findInText("aaaa", "aa")).toEqual([0, 2]);
    expect(findInText("abc", "")).toEqual([]);
  });

  test("stops counting at the cap", () => {
    expect(findInText("x".repeat(MAX_MATCHES + 50), "x")).toHaveLength(MAX_MATCHES);
  });
});

describe("replaceInText", () => {
  test("replaces every match, past the count's cap, and says how many", () => {
    expect(replaceInText("Id id ID", "id", "x")).toEqual({ text: "x x x", count: 3 });
    expect(replaceInText("Id id ID", "id", "x", { matchCase: true })).toEqual({
      text: "Id x ID",
      count: 1,
    });
    const many = "a".repeat(MAX_MATCHES + 5);
    expect(replaceInText(many, "a", "b")).toEqual({
      text: "b".repeat(MAX_MATCHES + 5),
      count: MAX_MATCHES + 5,
    });
  });

  test("a replacement holding the query is not replaced again; no match changes nothing", () => {
    expect(replaceInText("aa", "a", "aa")).toEqual({ text: "aaaa", count: 2 });
    expect(replaceInText("abc", "x", "y")).toEqual({ text: "abc", count: 0 });
    expect(replaceInText("abc", "", "y")).toEqual({ text: "abc", count: 0 });
  });
});
