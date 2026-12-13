/** Passphrases: words drawn from the EFF large list, and their entropy. */

import { randomBelow, type RandomSource } from "./random.js";

/** The size of the EFF large list, known before the list itself is loaded. */
export const LIST_SIZE = 7776;

/** `""` runs the words together, each with its capital: see `capitalises`. */
export type Separator = "-" | " " | "." | "_" | "";
export const SEPARATORS: readonly Separator[] = ["-", " ", ".", "_", ""];

export interface PassphraseOptions {
  words: number;
  separator: Separator;
  capitalise: boolean;
  /** Add one digit to the end of one word. */
  number: boolean;
}

/**
 * Whether the words are written with capitals: when asked, and always when they run together.
 * List words hold no capitals, so a capital starts each word and they are read only one way:
 * the strength is the same as with a separator.
 */
export const capitalises = (options: Pick<PassphraseOptions, "capitalise" | "separator">) =>
  options.capitalise || options.separator === "";

/**
 * `options.words` uniform picks from `list` (repeats allowed), each written with a capital first
 * letter when asked (`capitalises`); with `number`, a uniform digit appended to a uniformly chosen word. The
 * words are returned as written; joined with the separator, they are the passphrase.
 */
export function generatePassphrase(
  list: readonly string[],
  options: PassphraseOptions,
  source: RandomSource
): string[] {
  const words: string[] = [];
  const capitalise = capitalises(options);
  for (let i = 0; i < options.words; i++) {
    const word = list[randomBelow(list.length, source)];
    words.push(capitalise ? word[0].toUpperCase() + word.slice(1) : word);
  }
  if (options.number) {
    const at = randomBelow(words.length, source);
    words[at] += String(randomBelow(10, source));
  }
  return words;
}

/**
 * `words · log2(7776)`; capitals add nothing (every word has one), and a number adds
 * `log2(10 · words)`, one string for each position and digit.
 */
export function passphraseEntropy(words: number, number: boolean): number {
  return words * Math.log2(LIST_SIZE) + (number ? Math.log2(10 * words) : 0);
}
