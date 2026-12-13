/** Bits of entropy as the app shows them: never overstated, and labelled from what is shown. */

/** log2 of a positive BigInt, exact to a double's precision whatever its size. */
export function log2Big(n: bigint): number {
  if (n <= 0n) throw new RangeError("log2 of a number that is not positive");
  const bits = n.toString(2).length;
  if (bits <= 53) return Math.log2(Number(n));
  const shift = bits - 53;
  return shift + Math.log2(Number(n >> BigInt(shift)));
}

/** Rounded down to 0.1: the epsilon keeps an exact value such as 120 from showing as 119.9. */
export function roundDownBits(bits: number): number {
  return Math.floor(bits * 10 + 1e-9) / 10;
}

export type Strength = "weak" | "fair" | "strong" | "very-strong";

export const STRENGTH_LABELS: Record<Strength, string> = {
  weak: "Weak",
  fair: "Fair",
  strong: "Strong",
  "very-strong": "Very strong",
};

/** At 10^12 guesses a second: Weak under 50 bits, Fair under 72, Strong under 100. */
export function strengthLabel(shownBits: number): Strength {
  if (shownBits < 50) return "weak";
  if (shownBits < 72) return "fair";
  if (shownBits < 100) return "strong";
  return "very-strong";
}
