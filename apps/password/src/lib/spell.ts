/** Results written out a character or a word at a time, for reading aloud or checking by eye. */

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

const SYMBOLS: Record<string, string> = {
  "!": "exclamation mark",
  '"': "double quote",
  "#": "hash",
  $: "dollar",
  "%": "percent",
  "&": "ampersand",
  "'": "apostrophe",
  "(": "open parenthesis",
  ")": "close parenthesis",
  "*": "asterisk",
  "+": "plus",
  ",": "comma",
  "-": "hyphen",
  ".": "full stop",
  "/": "slash",
  ":": "colon",
  ";": "semicolon",
  "<": "less than",
  "=": "equals",
  ">": "greater than",
  "?": "question mark",
  "@": "at sign",
  "[": "open bracket",
  "\\": "backslash",
  "]": "close bracket",
  "^": "caret",
  _: "underscore",
  "`": "backtick",
  "{": "open brace",
  "|": "vertical bar",
  "}": "close brace",
  "~": "tilde",
  " ": "space",
};

/** "capital A", "b", "seven", "hash". */
export function charName(c: string): string {
  if (/^[0-9]$/.test(c)) return DIGITS[Number(c)];
  if (/^[A-Z]$/.test(c)) return `capital ${c}`;
  return SYMBOLS[c] ?? c;
}

/** A password or PIN, character by character. */
export const spellChars = (text: string): string[] => [...text].map(charName);

/**
 * A passphrase word by word: each word as itself, its digit (if any) and the separators named.
 * `["Correct", "horse7"]` with "-" is "Correct, hyphen, horse, seven".
 */
export function spellPassphrase(words: readonly string[], separator: string): string[] {
  const items: string[] = [];
  words.forEach((word, i) => {
    if (i && separator) items.push(charName(separator));
    const [, letters, digit] = /^(.*?)([0-9]?)$/.exec(word)!;
    items.push(letters);
    if (digit) items.push(charName(digit));
  });
  return items;
}
