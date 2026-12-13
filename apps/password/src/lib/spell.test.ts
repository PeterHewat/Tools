import { expect, test } from "bun:test";
import { DEFAULT_SYMBOLS } from "./charsets.js";
import { charName, spellChars, spellPassphrase } from "./spell.js";

test("a password is spelt character by character", () => {
  expect(spellChars("Ab7#")).toEqual(["capital A", "b", "seven", "hash"]);
});

test("every default symbol has a name", () => {
  for (const c of DEFAULT_SYMBOLS) expect(charName(c)).not.toBe(c);
});

test("a passphrase is spelt word by word, separators and digit named", () => {
  expect(spellPassphrase(["Correct", "horse7", "battery"], "-")).toEqual([
    "Correct",
    "hyphen",
    "horse",
    "seven",
    "hyphen",
    "battery",
  ]);
  expect(spellPassphrase(["t-shirt", "yo-yo"], " ")).toEqual(["t-shirt", "space", "yo-yo"]);
  // Run together: nothing between the words to name.
  expect(spellPassphrase(["Correct", "Horse7"], "")).toEqual(["Correct", "Horse", "seven"]);
});
