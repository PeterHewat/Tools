/**
 * What Password keeps for the whole app, in this browser: the mode and each mode's options. Read
 * field by field, anything missing, of the wrong type or out of range given its default or
 * clamped. Results are never kept.
 *
 * Password is released (AGENTS.md's saved formats): a change that cannot be read this way adds a
 * version and reads the unversioned shape as the one before it.
 */

import { readStored, writeStored } from "@tools/ui";
import { chosenSets, DEFAULT_SYMBOLS, parseSymbols } from "./lib/charsets.js";
import { SEPARATORS, type Separator } from "./lib/passphrase.js";

export const PREFS_KEY = "tools.password.prefs";

export type Mode = "password" | "passphrase" | "pin";
export const MODES: readonly Mode[] = ["password", "passphrase", "pin"];
export const COUNTS = [1, 5, 10] as const;
export type Count = (typeof COUNTS)[number];

export const LIMITS = {
  length: { min: 4, max: 128 },
  words: { min: 3, max: 12 },
  pinLength: { min: 4, max: 12 },
} as const;

export interface Prefs {
  mode: Mode;
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  symbolSet: string;
  avoidLookAlikes: boolean;
  eachSet: boolean;
  words: number;
  separator: Separator;
  capitalise: boolean;
  number: boolean;
  pinLength: number;
  count: Count;
  colour: boolean;
  /** Results shown as dots until a row's eye is pressed, for screens others can see. */
  hide: boolean;
}

export const DEFAULT_PREFS: Readonly<Prefs> = {
  mode: "password",
  length: 20,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  symbolSet: DEFAULT_SYMBOLS,
  avoidLookAlikes: false,
  eachSet: true,
  words: 6,
  separator: "-",
  capitalise: false,
  number: false,
  pinLength: 6,
  count: 5,
  colour: true,
  hide: false,
};

/** An integer clamped to `limit`, or undefined when `value` is not a number. */
export function clampInt(value: unknown, limit: { min: number; max: number }): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(limit.max, Math.max(limit.min, Math.round(value)));
}

export function parsePrefs(raw: unknown): Prefs {
  const s =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const d = DEFAULT_PREFS;
  const bool = (key: keyof Prefs): boolean =>
    typeof s[key] === "boolean" ? (s[key] as boolean) : (d[key] as boolean);
  const prefs: Prefs = {
    mode: MODES.find((m) => m === s.mode) ?? d.mode,
    length: clampInt(s.length, LIMITS.length) ?? d.length,
    lower: bool("lower"),
    upper: bool("upper"),
    digits: bool("digits"),
    symbols: bool("symbols"),
    symbolSet: typeof s.symbolSet === "string" ? parseSymbols(s.symbolSet).set : d.symbolSet,
    avoidLookAlikes: bool("avoidLookAlikes"),
    eachSet: bool("eachSet"),
    words: clampInt(s.words, LIMITS.words) ?? d.words,
    separator: SEPARATORS.find((sep) => sep === s.separator) ?? d.separator,
    capitalise: bool("capitalise"),
    number: bool("number"),
    pinLength: clampInt(s.pinLength, LIMITS.pinLength) ?? d.pinLength,
    count: COUNTS.find((c) => c === s.count) ?? d.count,
    colour: bool("colour"),
    hide: bool("hide"),
  };
  // Settings that leave nothing to draw from start again from the four sets' defaults.
  if (!chosenSets(prefs).length) {
    prefs.lower = d.lower;
    prefs.upper = d.upper;
    prefs.digits = d.digits;
    prefs.symbols = d.symbols;
  }
  return prefs;
}

export const readPrefs = (): Prefs => parsePrefs(readStored(PREFS_KEY));

export function writePrefs(prefs: Prefs): void {
  writeStored(PREFS_KEY, prefs);
}
