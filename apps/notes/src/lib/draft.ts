/** This tab's draft (sessionStorage): the open note, its base rev, the view, the search, edits. */
import { writeDraft } from "@tools/ui";
import type { View } from "./types.js";

export const DRAFT_VERSION = 1;

export interface NotesDraft {
  /** The open note (a new one too, before its first save), or null when none is open. */
  id: string | null;
  /** The rev this tab last loaded; 0 for a new note. */
  rev: number;
  view: View;
  search: string;
  /**
   * Made with New note in this tab, so dropped when left empty. A draft without it reads it from
   * the rev: a new note is at 0 until its first save.
   */
  fresh?: boolean;
  /** When the open note was made, kept for one whose record is gone by the reload. */
  created?: number;
  /** Unsaved edits, when there are any. */
  title?: string;
  text?: string;
}

/** The draft in `value` (from `readDraft`), field by field; null when there is none. */
export function readNotesDraft(value: Record<string, unknown> | null): NotesDraft | null {
  if (!value || Object.keys(value).length === 0) return null;
  const draft: NotesDraft = {
    id: typeof value.id === "string" && value.id ? value.id : null,
    rev:
      typeof value.rev === "number" && Number.isInteger(value.rev) && value.rev >= 0
        ? value.rev
        : 0,
    view: value.view === "edit" || value.view === "preview" ? value.view : "split",
    search: typeof value.search === "string" ? value.search : "",
  };
  if (typeof value.fresh === "boolean") draft.fresh = value.fresh;
  if (typeof value.created === "number" && Number.isFinite(value.created))
    draft.created = value.created;
  if (typeof value.title === "string") draft.title = value.title;
  if (typeof value.text === "string") draft.text = value.text;
  return draft;
}

/** Keeps the draft. One over the limit keeps all but the edits: `kept` false. */
export function writeNotesDraft(d: NotesDraft): { kept: boolean } {
  if (writeDraft("notes", DRAFT_VERSION, { ...d })) return { kept: true };
  const { title: _title, text: _text, ...rest } = d;
  writeDraft("notes", DRAFT_VERSION, rest);
  return { kept: false };
}
