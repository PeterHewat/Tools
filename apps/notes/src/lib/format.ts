import type { NoteRecord } from "./types.js";

/**
 * A note from stored data, or null when any field is missing or of the wrong kind. `version` is the
 * stored format's: version 1 had no `pinned`, read as not pinned.
 */
export function readNote(value: unknown, version: 1 | 2 = 2): NoteRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const n = value as Record<string, unknown>;
  if (typeof n.id !== "string" || n.id === "") return null;
  if (typeof n.title !== "string" || typeof n.text !== "string") return null;
  if (typeof n.created !== "number" || !Number.isFinite(n.created)) return null;
  if (typeof n.updated !== "number" || !Number.isFinite(n.updated)) return null;
  if (typeof n.rev !== "number" || !Number.isInteger(n.rev) || n.rev < 1) return null;
  if (version > 1 && typeof n.pinned !== "boolean") return null;
  return {
    id: n.id,
    title: n.title,
    text: n.text,
    created: n.created,
    updated: n.updated,
    rev: n.rev,
    pinned: version > 1 && n.pinned === true,
  };
}

export const newId = (): string => crypto.randomUUID();
