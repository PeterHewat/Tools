/** Notes' preferences (localStorage `tools.notes.prefs`), read field by field with defaults. */
import { readStored, writeStored } from "@tools/ui";
import type { Sort } from "./search.js";
import type { PhoneView, View } from "./types.js";

export const PREFS_KEY = "tools.notes.prefs";

export interface Prefs {
  sort: Sort;
  /** The view a new tab opens with. */
  view: View;
  /** The view an existing note opens in on a phone. */
  phoneView: PhoneView;
  list: boolean;
  images: boolean;
  /** The note a new tab opens. */
  lastNote: string | null;
  /** `YYYY-MM-DD`. */
  lastExport: string | null;
}

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.find((a) => a === value) ?? fallback;

const isDay = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

export function readPrefs(raw: string | null): Prefs {
  let s: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
      s = parsed as Record<string, unknown>;
  } catch {
    // Unreadable: all defaults.
  }
  return {
    sort: pick(s.sort, ["changed", "created", "title"], "changed"),
    view: pick(s.view, ["edit", "split", "preview"], "split"),
    phoneView: pick(s.phoneView, ["edit", "preview"], "edit"),
    list: typeof s.list === "boolean" ? s.list : true,
    images: typeof s.images === "boolean" ? s.images : false,
    lastNote: typeof s.lastNote === "string" && s.lastNote ? s.lastNote : null,
    lastExport: isDay(s.lastExport) ? s.lastExport : null,
  };
}

export function loadPrefs(): Prefs {
  const stored = readStored(PREFS_KEY);
  return readPrefs(stored === undefined ? null : JSON.stringify(stored));
}

export function savePrefs(p: Prefs): void {
  writeStored(PREFS_KEY, p);
}
