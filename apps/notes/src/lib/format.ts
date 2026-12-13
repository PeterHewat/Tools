import type { NoteRecord } from "./types.js";

/** A note from stored or imported data, or null when any field is missing or of the wrong kind. */
export function readNote(value: unknown): NoteRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const n = value as Record<string, unknown>;
  if (typeof n.id !== "string" || n.id === "") return null;
  if (typeof n.title !== "string" || typeof n.text !== "string") return null;
  if (typeof n.created !== "number" || !Number.isFinite(n.created)) return null;
  if (typeof n.updated !== "number" || !Number.isFinite(n.updated)) return null;
  if (typeof n.rev !== "number" || !Number.isInteger(n.rev) || n.rev < 1) return null;
  return {
    id: n.id,
    title: n.title,
    text: n.text,
    created: n.created,
    updated: n.updated,
    rev: n.rev,
  };
}

export const newId = (): string => crypto.randomUUID();
