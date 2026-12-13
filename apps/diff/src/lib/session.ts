/**
 * The tab's draft: both texts, their file names and the mode, in `@tools/ui`'s per-tab draft
 * (version 1). Each field is read with a default, so another app opening Diff can write only
 * `before` and `after`. The draft is versioned and fails closed: one of another version is
 * refused and left as it is, and the page says to clear the app's storage.
 */
import { readDraft, writeDraft } from "@tools/ui";

export type Mode = "text" | "json";

export interface Session {
  before: string;
  after: string;
  /** The file each side was opened from; null for typed or pasted text. */
  beforeName: string | null;
  afterName: string | null;
  mode: Mode;
}

export const DRAFT_VERSION = 1;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const name = (value: unknown) => (typeof value === "string" && value ? value : null);

export function parseSession(value: Record<string, unknown>): Session {
  return {
    before: text(value.before),
    after: text(value.after),
    beforeName: name(value.beforeName),
    afterName: name(value.afterName),
    mode: value.mode === "json" ? "json" : "text",
  };
}

export interface ReadSession {
  /** Null with no draft yet, one refused, or one dropped. */
  session: Session | null;
  /** The draft was of another version: what to tell the person. */
  error?: string;
  /** The last draft was too large to keep. */
  dropped?: true;
}

export function readSession(): ReadSession {
  const draft = readDraft("diff", DRAFT_VERSION);
  if (draft.error) return { session: null, error: draft.error };
  if (draft.dropped) return { session: null, dropped: true };
  return { session: draft.found ? parseSession(draft.value) : null };
}

/** False when the draft was too large to keep (or storage refused it). */
export function writeSession(session: Session): boolean {
  return writeDraft("diff", DRAFT_VERSION, { ...session });
}
