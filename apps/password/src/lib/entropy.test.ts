import { describe, expect, test } from "bun:test";
import { log2Big, roundDownBits, strengthLabel } from "./entropy.js";

describe("log2Big", () => {
  test("matches Math.log2 where both are exact", () => {
    for (const n of [1, 2, 3, 7, 1024, 94 ** 5, 2 ** 52 + 1])
      expect(log2Big(BigInt(n))).toBeCloseTo(Math.log2(n), 12);
  });

  test("handles numbers far beyond a double", () => {
    expect(log2Big(2n ** 1000n)).toBe(1000);
    expect(log2Big(94n ** 128n)).toBeCloseTo(128 * Math.log2(94), 9);
  });

  test("throws for zero", () => {
    expect(() => log2Big(0n)).toThrow();
  });
});

describe("roundDownBits", () => {
  test("never rounds up, and keeps exact values whole", () => {
    expect(roundDownBits(120)).toBe(120);
    expect(roundDownBits(131.09)).toBe(131);
    expect(roundDownBits(83.456)).toBe(83.4);
    expect(roundDownBits(Math.log2(10) * 12 * 10) / 1).toBe(398.6);
  });
});

describe("strengthLabel", () => {
  test("labels each threshold", () => {
    expect(strengthLabel(49.9)).toBe("weak");
    expect(strengthLabel(50)).toBe("fair");
    expect(strengthLabel(71.9)).toBe("fair");
    expect(strengthLabel(72)).toBe("strong");
    expect(strengthLabel(99.9)).toBe("strong");
    expect(strengthLabel(100)).toBe("very-strong");
  });
});
