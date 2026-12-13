import { describe, expect, test } from "bun:test";
import { roundDownBits } from "./entropy.js";
import { generatePassphrase, LIST_SIZE, passphraseEntropy } from "./passphrase.js";
import { createSource } from "./random.js";
import { WORDS } from "./words.js";

const OPTIONS = { words: 6, separator: "-", capitalise: false, number: false } as const;

test("the list holds 7776 unique words of lowercase letters and hyphens", () => {
  expect(WORDS).toHaveLength(LIST_SIZE);
  expect(new Set(WORDS).size).toBe(LIST_SIZE);
  for (const word of WORDS) expect(word).toMatch(/^[a-z-]+$/);
  expect(WORDS[0]).toBe("abacus");
  expect(WORDS.at(-1)).toBe("zoom");
});

describe("passphraseEntropy", () => {
  test("12.92 bits a word, and a number adds log2(10 · words)", () => {
    expect(roundDownBits(passphraseEntropy(6, false))).toBe(77.5);
    expect(roundDownBits(passphraseEntropy(6, true))).toBe(83.4);
    expect(roundDownBits(passphraseEntropy(3, false))).toBe(38.7);
  });
});

describe("generatePassphrase", () => {
  const source = createSource();
  const list = new Set(WORDS);

  test("draws the number of words asked, from the list", () => {
    for (let words = 3; words <= 12; words++) {
      const result = generatePassphrase(WORDS, { ...OPTIONS, words }, source);
      expect(result).toHaveLength(words);
      for (const word of result) expect(list.has(word)).toBe(true);
    }
  });

  test("capitalises every word when asked", () => {
    const result = generatePassphrase(WORDS, { ...OPTIONS, capitalise: true }, source);
    for (const word of result) {
      expect(word[0]).toMatch(/[A-Z]/);
      expect(list.has(word[0].toLowerCase() + word.slice(1))).toBe(true);
    }
  });

  test("words run together always keep their capitals, so each word is still read one way", () => {
    for (const capitalise of [false, true]) {
      const result = generatePassphrase(WORDS, { ...OPTIONS, separator: "", capitalise }, source);
      for (const word of result) expect(word[0]).toMatch(/[A-Z]/);
      // Split at each capital, the words come back as drawn.
      const joined = result.join("");
      expect(joined.split(/(?=[A-Z])/)).toEqual(result);
    }
  });

  test("Add a digit puts exactly one digit at the end of one word", () => {
    for (let i = 0; i < 50; i++) {
      const result = generatePassphrase(WORDS, { ...OPTIONS, number: true }, source);
      expect(result.join("-").match(/[0-9]/g)).toHaveLength(1);
      const withDigit = result.filter((word) => /[0-9]$/.test(word));
      expect(withDigit).toHaveLength(1);
      expect(list.has(withDigit[0].slice(0, -1))).toBe(true);
    }
  });
});
