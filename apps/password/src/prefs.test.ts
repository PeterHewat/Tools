import { expect, test } from "bun:test";
import { DEFAULT_PREFS, parsePrefs } from "./prefs.js";

test("nothing stored reads as the defaults", () => {
  expect(parsePrefs(undefined)).toEqual(DEFAULT_PREFS);
  expect(parsePrefs("text")).toEqual(DEFAULT_PREFS);
  expect(parsePrefs([1, 2])).toEqual(DEFAULT_PREFS);
});

test("fields of the wrong type read as their defaults", () => {
  const prefs = parsePrefs({
    mode: "vault",
    length: "20",
    lower: "yes",
    symbolSet: 5,
    separator: "/",
    count: 3,
    colour: null,
    hide: 1,
    words: Number.NaN,
  });
  expect(prefs).toEqual(DEFAULT_PREFS);
});

test("settings kept before Hide results read it as off", () => {
  const { hide: _hide, ...before } = DEFAULT_PREFS;
  expect(parsePrefs({ ...before, colour: false }).hide).toBe(false);
});

test("words run together are a separator of their own", () => {
  expect(parsePrefs({ separator: "" }).separator).toBe("");
});

test("numbers are clamped to their limits and rounded", () => {
  const prefs = parsePrefs({ length: 1000, words: 1, pinLength: 7.6 });
  expect(prefs.length).toBe(128);
  expect(prefs.words).toBe(3);
  expect(prefs.pinLength).toBe(8);
});

test("good values are kept", () => {
  const stored = {
    ...DEFAULT_PREFS,
    mode: "passphrase",
    length: 32,
    symbols: false,
    symbolSet: "!#",
    separator: " ",
    capitalise: true,
    count: 10,
    colour: false,
    hide: true,
  };
  expect(parsePrefs(stored)).toEqual(stored as typeof DEFAULT_PREFS);
});

test("the symbol set is filtered as the field filters it", () => {
  expect(parsePrefs({ symbolSet: "!!a é#" }).symbolSet).toBe("!#");
});

test("when no set reads as chosen, the four sets return to their defaults", () => {
  const prefs = parsePrefs({ lower: false, upper: false, digits: false, symbolSet: "" });
  expect([prefs.lower, prefs.upper, prefs.digits, prefs.symbols]).toEqual([true, true, true, true]);
  expect(prefs.symbolSet).toBe("");
});
