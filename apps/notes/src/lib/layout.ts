/**
 * The page's layouts by width, and the view the note shows in each. The widths are measured on
 * the built app with the beta badge in place (docs/apps/notes.md, "Widths"); styles.css holds the
 * same numbers in its media and container queries (a test keeps them together), so the first
 * paint is already right.
 */
import type { PhoneView, View } from "./types.js";

/** Below this window width the phone layout: one screen at a time. */
export const PHONE = 600;
/** Below this window width the list is a drawer over the note, not beside it. */
export const DRAWER = 760;
/** Split is offered while the note area is at least this wide. */
export const SPLIT = 760;

export type Layout = "wide" | "drawer" | "phone";

/** The phone's screen: the list first, then the note opened from it. */
export type Screen = "list" | "note";

/** The view the note shows: the phone's own, or the chosen one, Split as Edit without room. */
export function shownView(o: {
  layout: Layout;
  view: View;
  phoneView: PhoneView;
  splitRoom: boolean;
}): View {
  if (o.layout === "phone") return o.phoneView;
  return o.view === "split" && !o.splitRoom ? "edit" : o.view;
}

/** The history entry opening a note on the phone pushes: `{ notesNote: id }`. */
export interface NoteEntry {
  notesNote: string | null;
}

export const isNoteEntry = (entry: unknown): entry is NoteEntry =>
  typeof entry === "object" && entry !== null && "notesNote" in entry;

/** The phone's screen for a history entry: the note it names, if that note is the one open. */
export const screenFor = (entry: unknown, openId: string | null): Screen =>
  openId !== null && isNoteEntry(entry) && entry.notesNote === openId ? "note" : "list";
