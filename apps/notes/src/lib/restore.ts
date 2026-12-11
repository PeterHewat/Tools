/**
 * Which note a tab opens at start, from its draft, the stored notes and the prefs: the note it had
 * open with any unsaved edits, else the last note, else the first in the sort.
 */
import type { NotesDraft } from "./draft.js";
import { sortNotes, type Sort } from "./search.js";
import type { NoteRecord } from "./types.js";

/** The note to put in the pane. */
export interface Opened {
  id: string;
  /** The base revision its next save is checked against; 0 for a note never stored. */
  rev: number;
  created: number;
  title: string;
  text: string;
  /** Unsaved edits from before the reload: saved again at once. */
  dirty: boolean;
  /** Made with New note in this tab: dropped when left with no title and no text. */
  fresh: boolean;
}

export interface RestoreInput {
  draft: NotesDraft | null;
  notes: readonly NoteRecord[];
  lastNote: string | null;
  sort: Sort;
  /** False without IndexedDB: the draft is all there is. */
  storage: boolean;
  now: number;
  newId(): string;
}

const clean = (n: NoteRecord, fresh = false): Opened => ({
  id: n.id,
  rev: n.rev,
  created: n.created,
  title: n.title,
  text: n.text,
  dirty: false,
  fresh,
});

export function restoreOpen(input: RestoreInput): Opened | null {
  const { draft, notes, now } = input;
  if (!input.storage)
    return {
      id: draft?.id ?? input.newId(),
      rev: 0,
      created: now,
      title: draft?.title ?? "",
      text: draft?.text ?? "",
      dirty: false,
      fresh: false,
    };

  const stored = draft?.id ? notes.find((n) => n.id === draft.id) : undefined;
  if (draft && (draft.title !== undefined || draft.text !== undefined)) {
    // A new note (rev 0) whose first save committed before the draft caught up is the stored one.
    const fresh = draft.rev === 0;
    if (stored) {
      const title = draft.title ?? stored.title;
      const text = draft.text ?? stored.text;
      // Saved, and the tab went before the draft heard: nothing is unsaved.
      if (title === stored.title && text === stored.text) return clean(stored, fresh);
      return {
        id: stored.id,
        rev: fresh ? stored.rev : draft.rev,
        created: stored.created,
        title,
        text,
        dirty: true,
        fresh,
      };
    }
    const title = draft.title ?? "";
    const text = draft.text ?? "";
    // Not stored at rev > 0: deleted elsewhere, which its save will find.
    return {
      id: draft.id ?? input.newId(),
      rev: draft.id ? draft.rev : 0,
      created: now,
      title,
      text,
      dirty: !(fresh && title === "" && text === ""),
      fresh,
    };
  }

  const open =
    stored ??
    (input.lastNote ? notes.find((n) => n.id === input.lastNote) : undefined) ??
    sortNotes(notes, input.sort)[0];
  return open ? clean(open) : null;
}
