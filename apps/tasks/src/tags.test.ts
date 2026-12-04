import { describe, expect, test } from "bun:test";
import {
  TAG_MAX,
  adoptTag,
  cleanTag,
  keptTags,
  knownTags,
  matchesTags,
  sameTag,
  suggestTags,
  withTag,
  withoutTag,
} from "./tags.js";

const task = (tags: string[]) => ({ tags });

describe("cleanTag", () => {
  test("trims and collapses spaces, and refuses an empty or overlong name", () => {
    expect(cleanTag("  electrical  ")).toBe("electrical");
    expect(cleanTag("first   fix")).toBe("first fix");
    expect(cleanTag("   ")).toBeNull();
    expect(cleanTag("a".repeat(TAG_MAX))).toBe("a".repeat(TAG_MAX));
    expect(cleanTag("a".repeat(TAG_MAX + 1))).toBeNull();
  });
});

describe("known tags", () => {
  test("keep the first spelling and sort by name", () => {
    expect(sameTag("Electrical", "electrical")).toBe(true);
    expect(
      knownTags([task(["cellar", "Electrical"]), task(["electrical", "plumbing"]), task([])])
    ).toEqual(["cellar", "Electrical", "plumbing"]);
  });

  test("adopt a tag already used, in its spelling", () => {
    const known = ["Electrical", "cellar"];
    expect(adoptTag(known, " electrical ")).toBe("Electrical");
    expect(adoptTag(known, "windows")).toBe("windows");
    expect(adoptTag(known, "  ")).toBeNull();
  });
});

describe("a task's tags", () => {
  test("add once, and remove", () => {
    const known = ["Electrical"];
    expect(withTag([], known, "electrical")).toEqual(["Electrical"]);
    expect(withTag(["Electrical"], known, "ELECTRICAL")).toBeNull();
    expect(withTag(["cellar"], known, "   ")).toBeNull();
    expect(withoutTag(["cellar", "Electrical"], "electrical")).toEqual(["cellar"]);
  });
});

describe("suggestTags", () => {
  test("an empty field lists every tag not already on the task, and typing narrows it", () => {
    const known = ["cellar", "electrical", "plumbing"];
    expect(suggestTags(known, ["cellar"], "")).toEqual(["electrical", "plumbing"]);
    expect(suggestTags(known, ["cellar"], "e")).toEqual(["electrical"]);
    expect(suggestTags(known, [], "L")).toEqual(["cellar", "electrical", "plumbing"]);
  });
});

describe("filtering", () => {
  test("a task matches only when it has every selected tag", () => {
    const tags = ["cellar", "electrical"];
    expect(matchesTags(tags, [])).toBe(true);
    expect(matchesTags(tags, ["electrical"])).toBe(true);
    expect(matchesTags(tags, ["CELLAR", "electrical"])).toBe(true);
    expect(matchesTags(tags, ["cellar", "plumbing"])).toBe(false);
    expect(matchesTags(["plumbing"], ["cellar", "electrical"])).toBe(false);
  });

  test("a selection drops tags the project no longer uses, and keeps their spelling", () => {
    expect(keptTags(["CELLAR", "gone", "electrical"], ["electrical", "cellar"])).toEqual([
      "cellar",
      "electrical",
    ]);
  });
});
