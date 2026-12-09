/**
 * Diff's preferences, `tools.diff.prefs` in localStorage. Each field is read on its own with a
 * default for anything missing or unknown, so reading them never fails.
 */
import { readStored, writeStored } from "@tools/ui";

/** Side by side or unified, kept once chosen; null is Automatic, decided by the width. */
export type ViewChoice = "split" | "unified" | null;
export type PathStyle = "js" | "pointer";

export interface Prefs {
  view: ViewChoice;
  foldUnchanged: boolean;
  wrap: boolean;
  pathStyle: PathStyle;
}

export const DEFAULT_PREFS: Prefs = {
  view: null,
  foldUnchanged: true,
  wrap: true,
  pathStyle: "js",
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
  };
}

export const readPrefs = (): Prefs => parsePrefs(readStored(KEY));

export function writePrefs(prefs: Prefs): void {
  const { view, ...rest } = prefs;
  writeStored(KEY, view ? { view, ...rest } : rest);
}
