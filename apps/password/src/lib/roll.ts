/** How many sets of results flash by before the last one. */
const STEPS = 19;
/** The wait between two of them, in ms: at the middle of the roll, and at either end. */
const FAST = 30;
const SLOW = 150;

/** The waits between the sets shown after Generate: long, shorter to the middle, long again. */
export function rollDelays(): number[] {
  return Array.from({ length: STEPS }, (_, i) => {
    const fromMiddle = (2 * i) / (STEPS - 1) - 1;
    return FAST + (SLOW - FAST) * fromMiddle ** 2;
  });
}
