import { describe, expect, test } from "bun:test";
import { jsPath, jsonPointer } from "./path.js";

describe("path formats", () => {
  test("JavaScript style uses dots for identifiers and brackets otherwise", () => {
    expect(jsPath(["data", "shapes", 3, "id"])).toBe("data.shapes[3].id");
    expect(jsPath([0, "a b", "$x"])).toBe('[0]["a b"].$x');
    expect(jsPath([])).toBe("");
  });

  test("JSON Pointer escapes ~ and /", () => {
    expect(jsonPointer(["data", "shapes", 3])).toBe("/data/shapes/3");
    expect(jsonPointer(["a/b", "m~n", ""])).toBe("/a~1b/m~0n/");
    expect(jsonPointer([])).toBe("");
  });
});
