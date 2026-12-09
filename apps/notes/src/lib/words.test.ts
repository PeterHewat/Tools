import { expect, test } from "bun:test";
import { countCharacters, countWords } from "./words.js";

test("countWords", () => {
  expect(countWords("Hello, wörld — 2 x")).toBe(4);
  expect(countWords("")).toBe(0);
  expect(countWords("  \n ")).toBe(0);
});
test("countCharacters counts graphemes", () => {
  expect(countCharacters("a😀é")).toBe(3);
  expect(countCharacters("")).toBe(0);
});
