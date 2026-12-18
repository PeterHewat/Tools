/**
 * The pure half of Notes' store: the stored record, reading a set of them (failing closed), and
 * the per-note revision check a save makes inside its transaction.
 */
import { readNote } from "./format.js";
import type { NoteRecord } from "./types.js";

/**
 * The version of a stored record's format. Notes is released: a change to a note's shape bumps it
 * and reads the previous version in `decodeRecords`; a record from a newer version is refused.
 */
export const STORED_VERSION = 2;

export interface StoredRecord {
  v: number;
  note: NoteRecord;
}

export const encodeRecord = (note: NoteRecord): StoredRecord => ({ v: STORED_VERSION, note });

/** What was stored cannot be read by this version of the app. */
export interface StoreFailure {
  ok: false;
  /** What is wrong, one sentence each. */
  problems: string[];
  /** Every record in the store, exactly as it was read. */
  records: unknown[];
}

export type Decoded = { ok: true; notes: NoteRecord[] } | StoreFailure;

/** The notes in the stored records, or why they cannot be read. */
export function decodeRecords(records: readonly unknown[]): Decoded {
  const problems: string[] = [];
  const notes: NoteRecord[] = [];
  records.forEach((record, i) => {
    const r = record as Partial<StoredRecord> | null;
    const object = typeof r === "object" && r !== null;
    // Version 1 had no `pinned`.
    if (!object || (r.v !== 1 && r.v !== STORED_VERSION)) {
      const v = object ? r.v : undefined;
      problems.push(
        `Stored record ${i + 1} has format version ${JSON.stringify(v) ?? "(none)"}; this version of the app reads version ${STORED_VERSION} and earlier.`
      );
      return;
    }
    const note = readNote(r.note, r.v);
    if (note) notes.push(note);
    else problems.push(`Stored record ${i + 1} is not a readable note.`);
  });
  return problems.length ? { ok: false, problems, records: [...records] } : { ok: true, notes };
}

/** A save's override: none, over anything (Keep mine), or only where nothing is stored (Keep it). */
export type Force = boolean | "missing";

export type SaveOutcome =
  | { kind: "saved"; note: NoteRecord }
  | { kind: "conflict"; theirs: NoteRecord }
  | { kind: "deleted" };

/**
 * The decision inside a save, over the record as read (`undefined` when none is stored).
 * `baseRev` is the revision this tab last loaded (0 for a note never saved). A stale save is a
 * conflict, or a deletion when the record is gone, unless `force`. Throws when the record cannot
 * be read by this version. `force` "missing" stores a deleted note again but writes over nothing
 * (Keep it): a note back at another rev is still a conflict.
 */
export function applySave(
  stored: unknown,
  mine: Omit<NoteRecord, "rev">,
  baseRev: number,
  force: Force = false
): SaveOutcome {
  if (stored === undefined) {
    if (baseRev === 0) return { kind: "saved", note: { ...mine, rev: 1 } };
    return force ? { kind: "saved", note: { ...mine, rev: baseRev + 1 } } : { kind: "deleted" };
  }
  const decoded = decodeRecords([stored]);
  if (!decoded.ok) throw new Error(decoded.problems.join(" "));
  const theirs = decoded.notes[0];
  if (theirs.rev !== baseRev && force !== true) return { kind: "conflict", theirs };
  return { kind: "saved", note: { ...mine, rev: theirs.rev + 1 } };
}
