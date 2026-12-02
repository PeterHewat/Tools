import { describe, expect, test } from "bun:test";
import { dropTarget, gapIndex } from "./drop.js";

describe("gapIndex", () => {
  test("counts the midpoints above the dragged row's middle", () => {
    expect(gapIndex([10, 30, 50], 0)).toBe(0);
    expect(gapIndex([10, 30, 50], 20)).toBe(1);
    expect(gapIndex([10, 30, 50], 30)).toBe(1);
    expect(gapIndex([10, 30, 50], 60)).toBe(3);
    expect(gapIndex([], 5)).toBe(0);
  });
});

describe("dropTarget", () => {
  const all = new Set(["A", "B", "C", "D"]);
  test("moving up targets the first ready row below the gap", () => {
    expect(dropTarget(["A", "B", "C", "D"], all, "C", 0)).toBe(0);
    expect(dropTarget(["A", "B", "C", "D"], all, "C", 1)).toBe(1);
  });

  test("moving down targets the last ready row above the gap", () => {
    expect(dropTarget(["A", "B", "C", "D"], all, "A", 3)).toBe(3);
    expect(dropTarget(["A", "B", "C", "D"], all, "A", 2)).toBe(2);
  });

  test("dropped where it was moves nothing", () => {
    expect(dropTarget(["A", "B", "C", "D"], all, "B", 1)).toBeNull();
    expect(dropTarget(["A"], new Set(["A"]), "A", 0)).toBeNull();
  });

  test("passes over rows that are not ready", () => {
    // X is ticked, Y a blocked chain step shown in Ready.
    const rows = ["A", "X", "B", "Y", "C"];
    const ready = new Set(["A", "B", "C"]);
    // C dropped between X and B: above B, which is position 1 among A, B, C.
    expect(dropTarget(rows, ready, "C", 2)).toBe(1);
    // C dropped between A and X: still above B, the first ready row below.
    expect(dropTarget(rows, ready, "C", 1)).toBe(1);
    // A dropped between B and Y: below B.
    expect(dropTarget(rows, ready, "A", 2)).toBe(1);
    // A dropped between A's own next row X and B: nothing moves.
    expect(dropTarget(rows, ready, "A", 1)).toBeNull();
  });

  test("a row that is not ready moves nothing", () => {
    expect(dropTarget(["A", "B"], new Set(["A"]), "B", 0)).toBeNull();
  });
});
