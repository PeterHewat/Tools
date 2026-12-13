/**
 * Every random choice the app makes comes from here, and from `crypto.getRandomValues` alone.
 * The reader fills a buffer 256 values at a time, so a long password costs one call, not one a
 * character; tests pass their own `fill` to make every generator repeatable.
 */

export type Fill = (array: Uint32Array) => Uint32Array;

export interface RandomSource {
  /** The next uniform 32-bit unsigned integer. */
  nextUint32(): number;
}

const BATCH = 256;
const TWO_32 = 2 ** 32;

export function createSource(fill: Fill = (array) => crypto.getRandomValues(array)): RandomSource {
  const buffer = new Uint32Array(BATCH);
  let next = BATCH;
  return {
    nextUint32() {
      if (next === BATCH) {
        fill(buffer);
        next = 0;
      }
      return buffer[next++];
    },
  };
}

/**
 * A uniform integer in [0, n). Values from the top of the range that would make some results
 * more likely than others (`x >= 2^32 - 2^32 mod n`) are thrown away and read again.
 */
export function randomBelow(n: number, source: RandomSource): number {
  if (!Number.isInteger(n) || n < 1 || n > TWO_32) throw new RangeError(`Cannot draw below ${n}`);
  const limit = TWO_32 - (TWO_32 % n);
  let x = source.nextUint32();
  while (x >= limit) x = source.nextUint32();
  return x % n;
}
