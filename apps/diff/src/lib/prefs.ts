/**
 * Diff's preferences, `tools.diff.prefs` in localStorage. Each field is read on its own with a
 * default for anything missing or unknown, so reading them never fails.
 */
import { readStored, writeStored } from "@tools/ui";
import { NO_IGNORE, type Ignore } from "./line-compare.js";

/** Side by side or unified, kept once chosen; null is Automatic, decided by the width. */
export type ViewChoice = "split" | "unified" | null;
export type PathStyle = "js" | "pointer";

export interface Prefs {
  view: ViewChoice;
  foldUnchanged: boolean;
  wrap: boolean;
  pathStyle: PathStyle;
  /** What Text compares without; anything on compares whole lines in the plain layout. */
  ignore: Ignore;
}

export const DEFAULT_PREFS: Prefs = {
  view: null,
  foldUnchanged: true,
  wrap: true,
  pathStyle: "js",
  ignore: NO_IGNORE,
};

const KEY = "tools.diff.prefs";

export function parsePrefs(value: unknown): Prefs {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    view: raw.view === "split" || raw.view === "unified" ? raw.view : null,
    foldUnchanged: raw.foldUnchanged !== false,
    wrap: raw.wrap !== false,
    pathStyle: raw.pathStyle === "pointer" ? "pointer" : "js",
    ignore: parseIgnore(raw.ignore),
  };
}

function parseIgnore(value: unknown): Ignore {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    lineEndings: raw.lineEndings === true,
    trailing: raw.trailing === true,
    amount: raw.amount === true,
  };
}

export const readPrefs = (): Prefs => parsePrefs(readStored(KEY));

export function writePrefs(prefs: Prefs): void {
  const { view, ...rest } = prefs;
  writeStored(KEY, view ? { view, ...rest } : rest);
}
