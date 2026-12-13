/**
 * Other tabs: what a reload of the store means for the open note, the title of "Save mine as a
 * copy", and which of the page's bars shows when several want to.
 */
import { TITLE_MAX } from "./transfer.js";
import type { NoteRecord } from "./types.js";

export type SyncAction =
  | { kind: "none" }
  /** Changed elsewhere and nothing is unsaved here: show theirs. */
  | { kind: "load"; note: NoteRecord }
  /** Changed elsewhere while this tab has edits: the save will be refused. */
  | { kind: "conflict" }
  /** Gone from the store. */
  | { kind: "deleted" };

/** The open note against the notes just read from the store. */
export function syncOpen(
  open: { id: string; rev: number; dirty: boolean },
  stored: readonly NoteRecord[]
): SyncAction {
  // Never stored from here: nothing to compare.
  if (open.rev === 0) return { kind: "none" };
  const theirs = stored.find((n) => n.id === open.id);
  if (!theirs) return { kind: "deleted" };
  if (theirs.rev === open.rev) return { kind: "none" };
  return open.dirty ? { kind: "conflict" } : { kind: "load", note: theirs };
}

/** "Shopping (copy)", cut to the title limit without splitting a surrogate pair. */
export function copyTitle(title: string): string {
  const full = title ? `${title} (copy)` : "(copy)";
  if (full.length <= TITLE_MAX) return full;
  const code = full.charCodeAt(TITLE_MAX - 1);
  return full.slice(0, code >= 0xd800 && code <= 0xdbff ? TITLE_MAX - 1 : TITLE_MAX);
}

/**
 * The bars, most pressing first: an edit that cannot be saved (another tab changed the note), the
 * open note deleted elsewhere, then the last delete's Undo or an import's summary (one slot: each
 * replaces the other), then the standing no-storage message.
 */
export const BAR_ORDER = ["conflict", "deleted", "info", "storage"] as const;
export type BarKind = (typeof BAR_ORDER)[number];

/** The bar to show of those waiting, or null when none is. */
export function topBar(waiting: Partial<Record<BarKind, unknown>>): BarKind | null {
  return BAR_ORDER.find((k) => waiting[k] !== undefined) ?? null;
}
