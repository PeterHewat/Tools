/**
 * Differences that are hard to see, named from the two texts (not from the view). When the
 * texts differ but are equal once the byte-order mark, line endings, final line break, trailing
 * whitespace and Unicode normalisation are set aside, every one of those causes that applies is
 * named, in that order, in one sentence.
 */

export type Cause = "bom" | "lineEndings" | "finalBreak" | "trailing" | "normalisation";

const ORDER: readonly Cause[] = ["bom", "lineEndings", "finalBreak", "trailing", "normalisation"];

/**
 * Each cause set aside, applied in this order. Trailing whitespace leaves out U+FEFF, which `\s`
 * holds: a BOM before a line break is the BOM cause, not trailing whitespace.
 */
const SET_ASIDE: Record<Cause, (text: string) => string> = {
  bom: (t) => t.replace(/^﻿/, ""),
  lineEndings: (t) => t.replace(/\r\n?/g, "\n"),
  trailing: (t) => t.replace(/[^\S\r\n\uFEFF]+(?=\r\n|\r|\n|$)/g, ""),
  finalBreak: (t) => t.replace(/(?:\r\n|\r|\n)$/, ""),
  normalisation: (t) => t.normalize("NFC"),
};
const STEPS: readonly Cause[] = ["bom", "lineEndings", "trailing", "finalBreak", "normalisation"];

const setAside = (text: string, except?: Cause) =>
  STEPS.reduce((t, cause) => (cause === except ? t : SET_ASIDE[cause](t)), text);

/**
 * The causes that account for the difference, in order; null when the texts differ in more than
 * these. A cause applies when, with every other cause set aside, the texts still differ.
 */
export function causes(before: string, after: string): Cause[] | null {
  if (setAside(before) !== setAside(after)) return null;
  return ORDER.filter((cause) => setAside(before, cause) !== setAside(after, cause));
}

const NAMES: Record<Cause, string> = {
  bom: "byte-order mark",
  lineEndings: "line endings",
  finalBreak: "final line break",
  trailing: "trailing whitespace",
  normalisation: "Unicode normalisation",
};

function lineEndings(text: string): string {
  const kinds = new Set(text.match(/\r\n|\r|\n/g) ?? []);
  if (kinds.size > 1) return "has mixed line endings";
  const [only] = kinds;
  return only === "\r\n"
    ? "uses CRLF"
    : only === "\r"
      ? "uses CR"
      : only
        ? "uses LF"
        : "has no line breaks";
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function form(text: string): "NFC" | "NFD" | null {
  const nfc = text === text.normalize("NFC");
  const nfd = text === text.normalize("NFD");
  return nfc && !nfd ? "NFC" : nfd && !nfc ? "NFD" : null;
}

/** What one side is, for each cause that applies: only what it has, so absences go unsaid. */
function describe(text: string, applying: readonly Cause[], forms: boolean): string[] {
  const said: string[] = [];
  for (const cause of applying) {
    if (cause === "bom" && text.startsWith("﻿")) said.push("starts with a BOM");
    if (cause === "lineEndings") said.push(lineEndings(text));
    if (cause === "finalBreak" && /[\r\n]$/.test(text)) said.push("ends with a line break");
    if (cause === "trailing") {
      const lines = text.match(/[^\S\r\n\uFEFF]+(?:\r\n|\r|\n|$)/g)?.length ?? 0;
      if (lines) said.push(`has trailing whitespace on ${plural(lines, "line")}`);
    }
    if (cause === "normalisation" && forms) said.push(`is ${form(text)}`);
  }
  return said;
}

/** "a", "a and b", "a, b and c". */
const list = (items: readonly string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * The status line's sentence for two texts: "No differences" when they are the same, the
 * causes when they explain the difference, null for a real difference.
 */
export function notice(before: string, after: string): string | null {
  if (before === after) return "No differences";
  const applying = causes(before, after);
  if (!applying?.length) return null;
  // NFC or NFD only when each side is entirely one of them.
  const forms = !!form(before) && !!form(after);
  const sides = [
    ["Before", describe(before, applying, forms)],
    ["After", describe(after, applying, forms)],
  ] as const;
  const detail = sides
    .filter(([, said]) => said.length)
    .map(([name, said]) => `${name} ${list(said)}`)
    .join(", ");
  const head =
    applying.length === 1 && applying[0] === "normalisation"
      ? "Same text in a different Unicode normalisation"
      : `Only the ${list(applying.map((c) => NAMES[c]))} ${
          applying.length === 1 && applying[0] !== "lineEndings" ? "differs" : "differ"
        }`;
  return detail ? `${head}: ${detail}.` : `${head}.`;
}
