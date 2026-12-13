/** Passwords and PINs, and the exact entropy of each generator. */

import { log2Big } from "./entropy.js";
import { randomBelow, type RandomSource } from "./random.js";

/** With "at least one of each", a password cannot be shorter than the number of sets. */
export const passwordLength = (length: number, sets: number, eachSet: boolean): number =>
  eachSet ? Math.max(length, sets) : length;

/**
 * `length` uniform picks from the union of `sets` (which never overlap). With `eachSet`, a
 * password missing any set is thrown away whole and drawn again, so every valid password is
 * equally likely.
 */
export function generatePassword(
  sets: readonly string[],
  length: number,
  eachSet: boolean,
  source: RandomSource
): string {
  if (!sets.length) throw new RangeError("No character set to draw from");
  const alphabet = sets.join("");
  const setOf = sets.flatMap((chars, i) => [...chars].map(() => i));
  const size = passwordLength(length, sets.length, eachSet);
  for (;;) {
    let text = "";
    const seen = new Set<number>();
    for (let i = 0; i < size; i++) {
      const at = randomBelow(alphabet.length, source);
      text += alphabet[at];
      seen.add(setOf[at]);
    }
    if (!eachSet || seen.size === sets.length) return text;
  }
}

/**
 * How many passwords the generator can draw: `n^L`, or with `eachSet`, by inclusion–exclusion over
 * the sets, `Σ_{S ⊆ K} (−1)^|S| · (n − Σ_{i∈S} n_i)^L`.
 */
export function countPasswords(sizes: readonly number[], length: number, eachSet: boolean): bigint {
  const n = sizes.reduce((a, b) => a + b, 0);
  const L = BigInt(passwordLength(length, sizes.length, eachSet));
  if (!eachSet) return BigInt(n) ** L;
  let count = 0n;
  for (let mask = 0; mask < 1 << sizes.length; mask++) {
    let left = n;
    let odd = false;
    for (let i = 0; i < sizes.length; i++)
      if (mask & (1 << i)) {
        left -= sizes[i];
        odd = !odd;
      }
    const term = BigInt(left) ** L;
    count += odd ? -term : term;
  }
  return count;
}

/** Bits of entropy of `generatePassword` with these options. */
export function passwordEntropy(sets: readonly string[], length: number, eachSet: boolean): number {
  return log2Big(
    countPasswords(
      sets.map((s) => s.length),
      length,
      eachSet
    )
  );
}

/** `length` uniform digits. No pattern is left out. */
export function generatePin(length: number, source: RandomSource): string {
  let pin = "";
  for (let i = 0; i < length; i++) pin += String(randomBelow(10, source));
  return pin;
}

export const pinEntropy = (length: number): number => length * Math.log2(10);
