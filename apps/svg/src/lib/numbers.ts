/**
 * Lists of numbers as SVG writes them: spaces and commas between them are optional wherever a
 * sign or a second dot already says that a new number starts (`50-5`, `0-1`, `.5.5`).
 */

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

export const numbersIn = (text: string | null | undefined): number[] =>
  (text?.match(NUMBER) ?? []).map(Number);

/**
 * A path's `d` as its command letters and numbers. An arc's two flags are one digit each, which
 * optimisers write without anything after them: `a5 5 0 0110 10` goes to 10, 10.
 */
export function pathTokens(d: string): string[] {
  const tokens: string[] = [];
  const next = /[\s,]*(?:([a-z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?))/iy;
  const flag = /[\s,]*([01])/y;
  let arc = false;
  let argument = 0;
  for (let at = 0; at < d.length;) {
    const re: RegExp = arc && (argument % 7 === 3 || argument % 7 === 4) ? flag : next;
    re.lastIndex = at;
    const match: RegExpExecArray | null = re.exec(d);
    if (!match) {
      // Nothing that can be read here: past it.
      at++;
      continue;
    }
    at = re.lastIndex;
    const letter: string | undefined = re === next ? match[1] : undefined;
    if (letter) {
      arc = letter === "A" || letter === "a";
      argument = 0;
    } else argument++;
    tokens.push(letter ?? match[2] ?? match[1]!);
  }
  return tokens;
}
