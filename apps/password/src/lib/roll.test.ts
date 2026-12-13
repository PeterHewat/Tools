import { expect, test } from "bun:test";
import { rollDelays } from "./roll.js";

test("a roll starts slow, speeds up to its middle, then slows down again", () => {
  const delays = rollDelays();
  const middle = (delays.length - 1) / 2;
  for (let i = 1; i < delays.length; i++) {
    if (i <= middle) expect(delays[i]).toBeLessThan(delays[i - 1]);
    if (i > middle + 0.5) expect(delays[i]).toBeGreaterThan(delays[i - 1]);
  }
  expect(delays[0]).toBe(delays.at(-1)!);
  expect(delays[0]).toBeGreaterThan(4 * Math.min(...delays));
});

test("a roll is over in well under two seconds", () => {
  const total = rollDelays().reduce((sum, d) => sum + d, 0);
  expect(total).toBeGreaterThan(800);
  expect(total).toBeLessThan(1500);
});
