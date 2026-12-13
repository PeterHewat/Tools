/** The character sets a password draws from, and which of them are chosen. */

export const LOWER = "abcdefghijklmnopqrstuvwxyz";
export const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const DIGITS = "0123456789";
/** All 32 ASCII punctuation characters. */
export const DEFAULT_SYMBOLS = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";
/** Characters easily read as one another, left out of every set when asked. */
export const LOOK_ALIKES = "0Oo1Il|";

export type SetName = "lower" | "upper" | "digits" | "symbols";
export const SET_NAMES: readonly SetName[] = ["lower", "upper", "digits", "symbols"];

export interface SetOptions {
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  /** The symbol field's text; read through `parseSymbols`. */
  symbolSet: string;
  avoidLookAlikes: boolean;
}

/** Printable ASCII other than letters, digits and space. */
const isSymbol = (c: string) => /^[!-/:-@[-`{-~]$/.test(c);

/**
 * The symbols in `text`, each once and in the order typed, and what was ignored (each once):
 * anything that is not printable ASCII punctuation.
 */
export function parseSymbols(text: string): { set: string; ignored: string[] } {
  const set: string[] = [];
  const ignored: string[] = [];
  for (const c of text) {
    if (isSymbol(c)) {
      if (!set.includes(c)) set.push(c);
    } else if (!ignored.includes(c)) ignored.push(c);
  }
  return { set: set.join(""), ignored };
}

const withoutLookAlikes = (chars: string) =>
  [...chars].filter((c) => !LOOK_ALIKES.includes(c)).join("");

export interface ChosenSet {
  name: SetName;
  chars: string;
}

/**
 * The sets a password is drawn from: switched on, and not empty once look-alikes are left out.
 * Only these count towards the alphabet, the number of sets and "at least one of each".
 */
export function chosenSets(options: SetOptions): ChosenSet[] {
  const all: Record<SetName, string> = {
    lower: LOWER,
    upper: UPPER,
    digits: DIGITS,
    symbols: parseSymbols(options.symbolSet).set,
  };
  const sets: ChosenSet[] = [];
  for (const name of SET_NAMES) {
    if (!options[name]) continue;
    const chars = options.avoidLookAlikes ? withoutLookAlikes(all[name]) : all[name];
    if (chars) sets.push({ name, chars });
  }
  return sets;
}

/** The symbols in the field that the look-alike filter leaves out. */
export function lookAlikeSymbols(symbolSet: string): string[] {
  return [...parseSymbols(symbolSet).set].filter((c) => LOOK_ALIKES.includes(c));
}
