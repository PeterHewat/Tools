import { describe, expect, test } from "bun:test";
import { chosenSets, DEFAULT_SYMBOLS, lookAlikeSymbols, parseSymbols } from "./charsets.js";

const ALL = {
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  symbolSet: DEFAULT_SYMBOLS,
  avoidLookAlikes: false,
};

describe("parseSymbols", () => {
  test("keeps the 32 ASCII punctuation characters", () => {
    expect(DEFAULT_SYMBOLS).toHaveLength(32);
    expect(parseSymbols(DEFAULT_SYMBOLS)).toEqual({ set: DEFAULT_SYMBOLS, ignored: [] });
  });

  test("ignores letters, digits, space and anything beyond ASCII, each once; duplicates count once", () => {
    expect(parseSymbols("!!é a1é#€")).toEqual({ set: "!#", ignored: ["é", " ", "a", "1", "€"] });
  });
});

describe("chosenSets", () => {
  test("all four by default", () => {
    expect(chosenSets(ALL).map((s) => s.chars.length)).toEqual([26, 26, 10, 32]);
  });

  test("leaves look-alikes out of every set when asked", () => {
    const sets = chosenSets({ ...ALL, avoidLookAlikes: true });
    expect(sets.map((s) => s.chars.length)).toEqual([24, 24, 8, 31]);
    expect(sets.map((s) => s.chars).join("")).not.toMatch(/[0Oo1Il|]/);
  });

  test("a set switched on but emptied is not chosen", () => {
    const sets = chosenSets({ ...ALL, lower: false, symbolSet: "|", avoidLookAlikes: true });
    expect(sets.map((s) => s.name)).toEqual(["upper", "digits"]);
    expect(
      chosenSets({ ...ALL, lower: false, upper: false, digits: false, symbolSet: "" })
    ).toEqual([]);
  });
});

test("lookAlikeSymbols names what the filter leaves out", () => {
  expect(lookAlikeSymbols(DEFAULT_SYMBOLS)).toEqual(["|"]);
  expect(lookAlikeSymbols("!#")).toEqual([]);
});
