/**
 * Notes in and out: Import (picked or dropped files), Export all, Download .md, and the two copies.
 * Problems are said (a dialog, the status line), never thrown.
 */
import {
  copyText,
  downloadBlob,
  downloadText,
  formatLocalDate,
  pickFiles,
  showProblems,
} from "@tools/ui";
import { newId } from "./lib/format.js";
import { saveFailureReason } from "./lib/page.js";
import { sortNotes } from "./lib/search.js";
import {
  exportAll,
  type ImportFile,
  importSummary,
  noteMarkdown,
  parseImport,
  withUnsaved,
} from "./lib/transfer.js";
import type { NoteRecord } from "./lib/types.js";
import { streamDeflate, streamInflate } from "./lib/zip.js";
import type { Bars } from "./list.js";
import type { NotePane } from "./note-pane.js";
import type { AppState, NoteSession } from "./session.js";
import { addNotes } from "./store.js";
import type { Prefs } from "./lib/prefs.js";

/** What Import offers to pick. */
const ACCEPT = ".md,.markdown,.txt,.zip,text/markdown,text/plain,application/zip";

export interface FileOptions {
  state: AppState;
  session: NoteSession;
  pane: NotePane;
  bars: Bars;
  setPrefs(change: Partial<Prefs>): void;
  renderList(): void;
}

export function createFiles(o: FileOptions) {
  const { state, session, pane, bars } = o;

  async function importFiles(given?: readonly File[]) {
    if (!state.storage) return;
    const files = given ?? (await pickFiles(ACCEPT, true));
    if (files.length === 0) return;
    let read: ImportFile[];
    try {
      read = await Promise.all(
        files.map(async (f) => ({
          name: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
          modified: f.lastModified,
        }))
      );
    } catch {
      await showProblems("Nothing imported", "Nothing was added, because:", [
        "The files could not be read.",
      ]);
      return;
    }
    const result = await parseImport(read, streamInflate);
    if (!result.ok) {
      await showProblems("Nothing imported", "Nothing was added, because:", result.problems);
      return;
    }
    const added: NoteRecord[] = result.notes.map((n) => ({ ...n, id: newId(), rev: 1 }));
    // In turn with reloads, so one that read the store before the add cannot drop them.
    const problem = await session.inQueue(async () => {
      if (added.length === 0) return null;
      try {
        await addNotes(added);
      } catch (error) {
        return saveFailureReason(error);
      }
      state.notes = [...state.notes, ...added];
      return null;
    });
    if (problem !== null) {
      await showProblems("Nothing imported", "The notes could not be stored:", [problem]);
      return;
    }
    // In the Undo's place: the delete before an import is no longer undone.
    bars.set(
      "info",
      importSummary({ notes: added.length, skipped: result.skipped, loose: result.loose })
    );
    if (added[0]) await session.openNote(added[0].id);
    else o.renderList();
  }

  async function exportAllNotes() {
    if (!state.storage || (state.notes.length === 0 && !session.unstored())) return;
    // What was typed last is in the export: saved first, or as typed when the store refuses it.
    const notes = (await session.saveNow())
      ? state.notes
      : withUnsaved(state.notes, session.current());
    const now = new Date();
    let file: { filename: string; bytes: Uint8Array };
    try {
      file = await exportAll(sortNotes(notes, state.prefs.sort), now, streamDeflate);
    } catch (error) {
      await showProblems("Nothing exported", "The zip could not be written:", [
        error instanceof Error ? error.message : String(error),
      ]);
      return;
    }
    downloadBlob(file.filename, new Blob([file.bytes as BlobPart], { type: "application/zip" }));
    o.setPrefs({ lastExport: formatLocalDate(now) });
    o.renderList();
  }

  function downloadNote() {
    const note = session.current();
    if (!note) return;
    const file = noteMarkdown(note);
    downloadText(file.filename, file.text, "text/markdown");
  }

  const refused = "Not copied — the browser did not allow it";

  async function copyMarkdown() {
    const note = session.current();
    if (!note) return;
    pane.say((await copyText(note.text)) ? "Copied" : refused);
  }

  /** The preview as HTML with the Markdown as plain text, so it pastes formatted or as typed. */
  async function copyFormatted() {
    const note = session.current();
    if (!note || typeof ClipboardItem === "undefined") return;
    if (pane.preview.renderedText !== note.text) pane.renderNow();
    const html = pane.preview.toClipboardHtml();
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([note.text], { type: "text/plain" }),
        }),
      ]);
      pane.say("Copied");
    } catch {
      pane.say(refused);
    }
  }

  return { importFiles, exportAllNotes, downloadNote, copyMarkdown, copyFormatted };
}
