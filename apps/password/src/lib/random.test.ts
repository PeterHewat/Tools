import { describe, expect, test } from "bun:test";
import { createSource, randomBelow, type Fill } from "./random.js";

/** A fill that writes the given values in turn, then zeros. */
function fixed(values: number[]): { fill: Fill; calls: () => number } {
  let calls = 0;
  let at = 0;
  return {
    fill(array) {
      calls++;
      for (let i = 0; i < array.length; i++) array[i] = at < values.length ? values[at++] : 0;
      return array;
    },
    calls: () => calls,
  };
}

describe("createSource", () => {
  test("refills after 256 values", () => {
    const values = Array.from({ length: 600 }, (_, i) => i + 1);
    const { fill, calls } = fixed(values);
    const source = createSource(fill);
    expect(calls()).toBe(0);
    for (let i = 0; i < 256; i++) expect(source.nextUint32()).toBe(i + 1);
    expect(calls()).toBe(1);
    expect(source.nextUint32()).toBe(257);
    expect(calls()).toBe(2);
  });

  test("reads crypto.getRandomValues by default", () => {
    const source = createSource();
    const seen = new Set(Array.from({ length: 20 }, () => source.nextUint32()));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("randomBelow", () => {
  test("skips values at and above the rejection limit", () => {
    // 2^32 mod 10 = 6, so the limit is 2^32 - 6 = 4294967290.
    const limit = 2 ** 32 - 6;
    const { fill } = fixed([limit, 2 ** 32 - 1, limit + 3, limit - 1, 13]);
    const source = createSource(fill);
    expect(randomBelow(10, source)).toBe((limit - 1) % 10);
    expect(randomBelow(10, source)).toBe(3);
  });

  test("a power of two rejects nothing", () => {
    const { fill } = fixed([2 ** 32 - 1]);
    expect(randomBelow(16, createSource(fill))).toBe(15);
  });

  test("refuses a range it cannot draw from", () => {
    const source = createSource(fixed([]).fill);
    expect(() => randomBelow(0, source)).toThrow();
    expect(() => randomBelow(1.5, source)).toThrow();
  });
});
