import { describe, expect, test } from "bun:test";
import { chosenSets, DEFAULT_SYMBOLS } from "./charsets.js";
import { roundDownBits } from "./entropy.js";
import {
  countPasswords,
  generatePassword,
  generatePin,
  passwordEntropy,
  pinEntropy,
} from "./password.js";
import { createSource, type Fill } from "./random.js";

/** A repeatable stand-in for getRandomValues (mulberry32), so these tests never flake. */
function seeded(seed: number): Fill {
  let a = seed >>> 0;
  return (array) => {
    for (let i = 0; i < array.length; i++) {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      array[i] = (t ^ (t >>> 14)) >>> 0;
    }
    return array;
  };
}

/** Every string of `length` over `alphabet`. */
function* strings(alphabet: string, length: number): Generator<string> {
  if (length === 0) return yield "";
  for (const rest of strings(alphabet, length - 1)) for (const c of alphabet) yield rest + c;
}

const DEFAULTS = {
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  symbolSet: DEFAULT_SYMBOLS,
  avoidLookAlikes: false,
};
const chars = (options = DEFAULTS) => chosenSets(options).map((s) => s.chars);

describe("passwordEntropy", () => {
  test("matches brute-force enumeration for small sets", () => {
    const sets = ["ab", "cd", "e"];
    for (let length = 1; length <= 6; length++) {
      let all = 0;
      let valid = 0;
      for (const s of strings(sets.join(""), length)) {
        all++;
        if (sets.every((set) => [...set].some((c) => s.includes(c)))) valid++;
      }
      const sizes = sets.map((s) => s.length);
      expect(countPasswords(sizes, length, false)).toBe(BigInt(all));
      // Below three characters, the rule lengthens the password to one of each.
      if (length >= 3) expect(countPasswords(sizes, length, true)).toBe(BigInt(valid));
      else expect(countPasswords(sizes, length, true)).toBe(countPasswords(sizes, 3, true));
    }
  });

  test("known values at the defaults", () => {
    expect(roundDownBits(passwordEntropy(chars(), 20, true))).toBe(130.9);
    expect(roundDownBits(passwordEntropy(chars(), 20, false))).toBe(131);
  });

  test("a set emptied by the look-alike filter does not enter the count or the rule", () => {
    const sets = chars({ ...DEFAULTS, symbolSet: "|", avoidLookAlikes: true });
    expect(sets).toHaveLength(3);
    expect(countPasswords([24, 24, 8], 4, true)).toBe(
      countPasswords(
        sets.map((s) => s.length),
        4,
        true
      )
    );
    expect(passwordEntropy(sets, 4, true)).toBeGreaterThan(0);
  });

  test("with the rule, a length below the number of sets is clamped up and the count is never 0", () => {
    expect(countPasswords([1, 1, 1, 1], 2, true)).toBe(24n);
    expect(generatePassword(["a", "b", "c", "d"], 2, true, createSource(seeded(1)))).toHaveLength(
      4
    );
  });
});

describe("generatePassword", () => {
  test("uses only chosen, non-look-alike characters, at the right length", () => {
    const options = { ...DEFAULTS, digits: false, avoidLookAlikes: true };
    const sets = chars(options);
    const allowed = new Set(sets.join(""));
    const source = createSource(seeded(7));
    for (let i = 0; i < 200; i++) {
      const length = 4 + (i % 40);
      const password = generatePassword(sets, length, i % 2 === 0, source);
      expect(password).toHaveLength(length);
      for (const c of password) expect(allowed.has(c)).toBe(true);
      expect(password).not.toMatch(/[0-9|Ol1Io]/);
    }
  });

  test("with the rule, every valid string is equally likely (chi-square)", () => {
    // Sets "ab" and "c", length 3: 27 strings, of which 18 hold a letter and a "c".
    const valid = [...strings("abc", 3)].filter((s) => s.includes("c") && /[ab]/.test(s));
    expect(valid).toHaveLength(18);
    const counts = new Map(valid.map((s) => [s, 0]));
    const draws = 18_000;
    const source = createSource(seeded(42));
    for (let i = 0; i < draws; i++) {
      const s = generatePassword(["ab", "c"], 3, true, source);
      expect(counts.has(s)).toBe(true);
      counts.set(s, counts.get(s)! + 1);
    }
    const expected = draws / valid.length;
    const chi = [...counts.values()].reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
    // The critical value for 17 degrees of freedom at p = 0.001.
    expect(chi).toBeLessThan(40.79);
  });

  test("refuses to draw from no set", () => {
    expect(() => generatePassword([], 8, true, createSource(seeded(1)))).toThrow();
  });
});

describe("PIN", () => {
  test("digits only, at the length asked", () => {
    const source = createSource(seeded(3));
    for (let length = 4; length <= 12; length++)
      expect(generatePin(length, source)).toMatch(new RegExp(`^[0-9]{${length}}$`));
  });

  test("entropy", () => {
    expect(roundDownBits(pinEntropy(6))).toBe(19.9);
    expect(pinEntropy(4)).toBeCloseTo(13.2877, 4);
  });
});
