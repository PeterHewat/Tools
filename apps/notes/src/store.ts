/**
 * Where notes are kept: IndexedDB database "tools-notes", object store "notes", one record per
 * note (`{ v, note }`, key path `note.id`). The decisions are pure (`lib/records.ts`); this is
 * the thin IndexedDB layer around them, through `openStore` from `@tools/ui`. Every write
 * resolves once its transaction has completed, then tells the other tabs.
 */
import { openStore } from "@tools/ui";
import {
  type Decoded,
  type Force,
  type SaveOutcome,
  applySave,
  decodeRecords,
  encodeRecord,
} from "./lib/records.js";
import type { NoteRecord } from "./lib/types.js";

const STORE = "notes";

const { writing, request, announce, onChange, persist } = openStore({
  name: "tools-notes",
  version: 1,
  store: STORE,
  upgrade: (db, oldVersion) => {
    if (oldVersion < 1) db.createObjectStore(STORE, { keyPath: "note.id" });
  },
  channel: "tools-notes",
  openError: "Could not open the note store.",
});

/** Calls `listener` whenever another tab changes the store. Returns an unsubscribe. */
export const onNotesChange = onChange;

/** Asks once for storage the browser keeps under pressure. */
export { persist };

/** Every note, or why they cannot be read. Rejects only when IndexedDB cannot be used. */
export async function loadNotes(): Promise<Decoded> {
  return decodeRecords(await writing((store) => request(store.getAll())));
}

/** Saves one note if its stored rev is `baseRev` (or as `force` allows), in one transaction. */
export async function saveNote(
  mine: Omit<NoteRecord, "rev">,
  baseRev: number,
  force: Force = false
): Promise<SaveOutcome> {
  const outcome = await writing(async (store) => {
    const result = applySave(await request(store.get(mine.id)), mine, baseRev, force);
    if (result.kind === "saved") store.put(encodeRecord(result.note));
    return result;
  });
  if (outcome.kind === "saved") announce();
  return outcome;
}

/**
 * Deletes one note, reading it in the same transaction: resolves with the record exactly as it
 * was removed (for Undo), or null when none was stored. A record this version cannot read
 * (written by a newer one in another tab) is not deleted: it rejects, and nothing changes.
 */
export async function deleteNote(id: string): Promise<NoteRecord | null> {
  const gone = await writing(async (store) => {
    const record: unknown = await request(store.get(id));
    if (record === undefined) return null;
    const decoded = decodeRecords([record]);
    if (!decoded.ok) throw new Error(decoded.problems.join(" "));
    store.delete(id);
    return decoded.notes[0];
  });
  announce();
  return gone;
}

/**
 * Undo: puts a deleted note back exactly as given, unless a note with its ID is stored again
 * (Keep it in another tab), which is left as it is. Resolves with the note stored afterwards.
 */
export async function restoreNote(note: NoteRecord): Promise<NoteRecord> {
  const back = await writing(async (store) => {
    const stored: unknown = await request(store.get(note.id));
    if (stored === undefined) {
      store.put(encodeRecord(note));
      return note;
    }
    const decoded = decodeRecords([stored]);
    if (!decoded.ok) throw new Error(decoded.problems.join(" "));
    return decoded.notes[0];
  });
  if (back === note) announce();
  return back;
}

/** Adds several notes at once, all or none (an import). */
export async function addNotes(notes: readonly NoteRecord[]): Promise<void> {
  await writing((store) => {
    for (const n of notes) store.put(encodeRecord(n));
  });
  announce();
}

/** Empties the store: the way out of a failure, once what was stored is downloaded. */
export async function clearNotes(): Promise<void> {
  await writing((store) => void store.clear());
  announce();
}
