/**
 * Where notes are kept: IndexedDB database "tools-notes", object store "notes", one record per
 * note (`{ v, note }`, key path `note.id`). The decisions are pure (`lib/records.ts`); this is
 * the thin IndexedDB layer around them, through `openStore` from `@tools/ui`. Every write
 * resolves once its transaction has completed, then tells the other tabs.
 */
import { openStore } from "@tools/ui";
import {
  type Decoded,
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

/** Saves one note if its stored rev is `baseRev` (or `force`), in one transaction. */
export async function saveNote(
  mine: Omit<NoteRecord, "rev">,
  baseRev: number,
  force = false
): Promise<SaveOutcome> {
  const outcome = await writing(async (store) => {
    const result = applySave(await request(store.get(mine.id)), mine, baseRev, force);
    if (result.kind === "saved") store.put(encodeRecord(result.note));
    return result;
  });
  if (outcome.kind === "saved") announce();
  return outcome;
}

export async function deleteNote(id: string): Promise<void> {
  await writing((store) => void store.delete(id));
  announce();
}

/** Puts a note back exactly as given (Undo, Keep it). */
export async function restoreNote(note: NoteRecord): Promise<void> {
  await writing((store) => void store.put(encodeRecord(note)));
  announce();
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
