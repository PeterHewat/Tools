/**
 * The open note and its saving: the draft that holds unsaved edits, saves one at a time with the
 * rev check, leaving one note for another, other tabs' changes and the bars that resolve them,
 * Delete with Undo, and which note a tab opens at start. The pane shows; this decides.
 */
import { debounce } from "@tools/ui";
import { type NotesDraft, writeNotesDraft } from "./lib/draft.js";
import { newId } from "./lib/format.js";
import { saveFailureReason } from "./lib/page.js";
import type { Prefs } from "./lib/prefs.js";
import type { Force, SaveOutcome } from "./lib/records.js";
import { restoreOpen } from "./lib/restore.js";
import { displayTitle } from "./lib/search.js";
import { copyTitle, syncOpen } from "./lib/sync.js";
import type { NoteRecord, View } from "./lib/types.js";
import type { Bars } from "./list.js";
import type { NotePane, SaveState } from "./note-pane.js";
import { tickEdit } from "./preview.js";
import { deleteNote, loadNotes, restoreNote, saveNote } from "./store.js";

/** How long typing pauses before the note is saved. */
const SAVE_DELAY = 500;

/** The note open in the pane. Its title and text are the pane's; this is what saving needs. */
interface Session {
  id: string;
  /** The revision this tab last loaded or saved; 0 for a note never stored. */
  rev: number;
  created: number;
  /** Made with New note in this tab: dropped when left with no title and no text. */
  fresh: boolean;
  /** Edits not yet saved. */
  dirty: boolean;
  /** A bar waits for a choice: saves stop and the note stays open until it is made. */
  blocked: "conflict" | "deleted" | null;
  /** What that bar says. */
  said?: string;
}

/** What the session shares with the rest of the app. */
export interface AppState {
  readonly storage: boolean;
  /** The notes as stored, as this tab last read or wrote them. */
  notes: NoteRecord[];
  prefs: Prefs;
  view: View;
  query: string;
  words: readonly string[];
}

export interface SessionOptions {
  state: AppState;
  pane: NotePane;
  bars: Bars;
  setPrefs(change: Partial<Prefs>): void;
  setView(view: View, remember?: boolean): void;
  renderList(): void;
  /** A note was put in the pane, or the pane closed. */
  onShow(): void;
  /** The last note was deleted: focus went with it. */
  onEmpty(): void;
  /** The notes in the order the list shows them. */
  shown(): readonly NoteRecord[];
}

export interface NoteSession {
  readonly openId: string | null;
  /** Keeps the tab's draft: the open note, its base rev, the view, the search and any edits. */
  keepDraft(): void;
  /** Saves the open note's edits now. Resolves false when they could not be saved. */
  saveNow(): Promise<boolean>;
  /**
   * Runs `run` in turn with saves and reloads, for any write to the store that also changes the
   * notes held here, so a reload read before it cannot undo it.
   */
  inQueue<T>(run: () => Promise<T>): Promise<T>;
  /** The title or text was edited. */
  changed(): void;
  openNote(id: string): Promise<unknown>;
  newNote(): Promise<unknown> | undefined;
  deleteOpen(): Promise<unknown> | undefined;
  /** A task box in the preview was ticked; ignored when the preview was behind the text. */
  tick(at: number, checked: boolean): void;
  /** Pins or unpins the open note, saved at once; its changed time stays as it was. */
  pin(pinned: boolean): Promise<unknown> | undefined;
  /** The open note as it is in the pane, or null. */
  current(): NoteRecord | null;
  /** Edits the store refused, or that wait for a choice in a bar. */
  stuck(): boolean;
  /** The open note has a title or text but was never stored (its first save refused). */
  unstored(): boolean;
  /** Reads the store again and follows what other tabs changed. */
  sync(): Promise<unknown>;
  /** The page is going (`pagehide`); `persisted` when it may come back from the cache. */
  pageHide(persisted: boolean): void;
  /** Opens the note the tab had, with its edits, or the last note, or the first. */
  start(draft: NotesDraft | null): void;
}

export function createSession(o: SessionOptions): NoteSession {
  const { state, pane, bars } = o;
  const { storage } = state;
  let session: Session | null = null;
  let saveState: SaveState = { kind: "none" };

  const find = (id: string) => state.notes.find((n) => n.id === id);
  /** Pins belong to the stored note: one never stored is not pinned. */
  const pinnedOf = (id: string) => find(id)?.pinned ?? false;
  const upsert = (note: NoteRecord) => {
    state.notes = find(note.id)
      ? state.notes.map((n) => (n.id === note.id ? note : n))
      : [...state.notes, note];
  };

  function showSave(next: SaveState) {
    saveState = next;
    pane.setSave(next);
  }

  /** The save state for a note at rest: Saved once stored, nothing before. */
  const restingState = (s: Session): SaveState =>
    !storage
      ? { kind: "none" }
      : s.dirty
        ? { kind: "saving" }
        : s.rev > 0
          ? { kind: "saved" }
          : { kind: "none" };

  function keepDraft() {
    const s = session;
    const d: NotesDraft = {
      // Kept at rev 0 too: a new note whose first save lands before a crash is found by its ID.
      id: s?.id ?? null,
      rev: s?.rev ?? 0,
      view: state.view,
      search: state.query,
    };
    if (s) {
      d.fresh = s.fresh;
      d.created = s.created;
    }
    if (s && (s.dirty || !storage)) {
      d.title = pane.title.value;
      d.text = pane.editor.text;
    }
    pane.setDraftKept(writeNotesDraft(d).kept);
  }

  function current(): NoteRecord | null {
    if (!session) return null;
    return {
      id: session.id,
      title: pane.title.value,
      text: pane.editor.text,
      created: session.created,
      updated: Date.now(),
      rev: session.rev,
      pinned: pinnedOf(session.id),
    };
  }

  // ---- Saving ----

  const saveSoon = debounce(() => void saveNow(), SAVE_DELAY);
  /** Saves and reloads run one at a time, each on the note as it is when its turn comes. */
  let queue: Promise<unknown> = Promise.resolve();
  function queued<T>(run: () => Promise<T>): Promise<T> {
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  }

  function saveNow(): Promise<boolean> {
    saveSoon.cancel();
    return queued(() => saveOnce());
  }

  /** One save. `force`: over whatever is stored (Keep mine), or only if nothing is (Keep it). */
  async function saveOnce(force: Force = false): Promise<boolean> {
    const s = session;
    if (!s || !s.dirty) return true;
    // The draft holds the edits until the store has them.
    keepDraft();
    if (!storage) {
      s.dirty = false;
      return true;
    }
    if (s.blocked) return false;
    s.dirty = false;
    showSave({ kind: "saving" });
    let outcome: SaveOutcome;
    try {
      outcome = await saveNote(
        {
          id: s.id,
          title: pane.title.value,
          text: pane.editor.text,
          created: s.created,
          updated: Date.now(),
          pinned: pinnedOf(s.id),
        },
        s.rev,
        force
      );
    } catch (error) {
      s.dirty = true;
      showSave({ kind: "failed", reason: saveFailureReason(error) });
      // Export all follows: it can still take a note never stored.
      o.renderList();
      return false;
    }
    if (outcome.kind !== "saved") {
      s.dirty = true;
      block(s, outcome.kind);
      return false;
    }
    s.rev = outcome.note.rev;
    upsert(outcome.note);
    if (session === s) {
      if (state.prefs.lastNote !== s.id) o.setPrefs({ lastNote: s.id });
      // A change typed while it saved is saved after its own pause.
      showSave(s.dirty ? { kind: "saving" } : { kind: "saved" });
      // Always: the draft's base rev moves on with every save, typed meanwhile or not.
      keepDraft();
    }
    o.renderList();
    return true;
  }

  function changed() {
    const s = session;
    if (!s) return;
    s.dirty = true;
    if (saveState.kind === "saved" || saveState.kind === "none")
      showSave(storage ? { kind: "saving" } : { kind: "none" });
    // At once for a note not yet stored, but not at every key while the store refuses.
    if (storage && s.rev === 0 && saveState.kind !== "failed") void saveNow();
    else saveSoon();
  }

  const isEmpty = () => pane.title.value.trim() === "" && pane.editor.text.trim() === "";

  /**
   * Before another note opens: the edits saved, and a new note left with no title and no text
   * dropped. False, with the note still open, when they cannot be saved or a bar waits for a
   * choice; the bar then takes focus, so the reason is in front of the person.
   */
  async function leave(): Promise<boolean> {
    const s = session;
    if (!s) return true;
    // Deleted elsewhere with nothing typed here: there is nothing to keep.
    if (s.blocked === "deleted" && !s.dirty) {
      unblock(s);
      return true;
    }
    if (s.blocked || !(await saveNow())) {
      if (session?.blocked) bars.focus();
      return false;
    }
    if (s.fresh && isEmpty() && s.rev > 0)
      await queued(async () => {
        try {
          await deleteNote(s.id);
          state.notes = state.notes.filter((n) => n.id !== s.id);
          if (state.prefs.lastNote === s.id) o.setPrefs({ lastNote: null });
        } catch {
          // Left in the list as "Untitled"; it can be deleted from there.
        }
      });
    return true;
  }

  // ---- Opening ----

  /** Opening notes runs one at a time, each after the one before has been left. */
  let opening: Promise<unknown> = Promise.resolve();
  const inTurn = (run: () => Promise<void>) => {
    opening = opening.then(run).catch(() => {});
    return opening;
  };

  /** Puts a note in the pane, or closes it (null). */
  function show(s: Session | null, title = "", text = "") {
    session = s;
    if (!s) {
      pane.setOpen(false);
      showSave({ kind: "none" });
    } else {
      pane.open(title, text);
      pane.setOpen(true);
      showSave(restingState(s));
      if (s.rev > 0 && state.prefs.lastNote !== s.id) o.setPrefs({ lastNote: s.id });
    }
    keepDraft();
    o.renderList();
    o.onShow();
  }

  const sessionOf = (note: NoteRecord): Session => ({
    id: note.id,
    rev: note.rev,
    created: note.created,
    fresh: false,
    dirty: false,
    blocked: null,
  });

  function openNote(id: string) {
    return inTurn(async () => {
      if (session?.id === id) {
        if (state.words.length) pane.markWords(state.words);
        return;
      }
      if (!(await leave())) return;
      const note = find(id);
      if (!note) return;
      show(sessionOf(note), note.title, note.text);
      // Opened from a search: its matches are marked, the first selected.
      if (state.words.length) pane.markWords(state.words);
    });
  }

  function newNote() {
    if (!storage) return;
    return inTurn(async () => {
      if (!(await leave())) return;
      show(
        { id: newId(), rev: 0, created: Date.now(), fresh: true, dirty: false, blocked: null },
        "",
        ""
      );
      // There is nothing to preview yet.
      o.setView("edit", false);
      pane.title.focus();
    });
  }

  function tick(at: number, checked: boolean) {
    if (!session) return;
    const text = pane.editor.text;
    // `at` is an offset in the text the preview showed: behind the text, it may now be another
    // task's. The preview catches up and the tick is dropped, to be made again on what it shows.
    if (pane.preview.renderedText !== text) {
      pane.renderNow();
      return;
    }
    const edit = tickEdit(text, at, checked);
    if (!edit) return;
    pane.editor.setText(text.slice(0, edit.from) + edit.insert + text.slice(edit.to), "edit");
    // The box ticked stays under the pointer, wherever the preview was scrolled to.
    pane.renderNow(true);
    void saveNow();
  }

  function pin(pinned: boolean) {
    const s = session;
    if (!storage || !s) return;
    saveSoon.cancel();
    return queued(async () => {
      if (session !== s) return;
      if (s.blocked) {
        bars.focus();
        return;
      }
      // Edits first, as a save of their own, so the pin does not move the changed time.
      if (!(await saveOnce())) return;
      let outcome: SaveOutcome;
      try {
        outcome = await saveNote(
          {
            id: s.id,
            title: pane.title.value,
            text: pane.editor.text,
            created: s.created,
            updated: find(s.id)?.updated ?? Date.now(),
            pinned,
          },
          s.rev
        );
      } catch (error) {
        showSave({ kind: "failed", reason: saveFailureReason(error) });
        return;
      }
      if (outcome.kind !== "saved") {
        block(s, outcome.kind);
        return;
      }
      s.rev = outcome.note.rev;
      upsert(outcome.note);
      if (session === s) {
        showSave(restingState(s));
        keepDraft();
      }
      o.renderList();
    });
  }

  // ---- Other tabs ----

  /**
   * A save was refused, or a reload found the note gone: the bar that resolves it. `message`
   * replaces the conflict bar's wording (when another tab's version could not be read).
   */
  function block(s: Session, kind: "conflict" | "deleted", message?: string) {
    const said =
      kind === "conflict" ? (message ?? "Changed in another tab") : "Deleted in another tab";
    if (s.blocked === kind && s.said === said) return;
    if (s.blocked && s.blocked !== kind) bars.clear(s.blocked);
    s.blocked = kind;
    s.said = said;
    showSave({ kind: "refused" });
    if (kind === "conflict")
      bars.set("conflict", said, [
        { label: "Keep mine", run: () => keepMine(s) },
        { label: "Use theirs", run: () => useTheirs(s) },
        { label: "Save mine as a copy", run: () => saveCopy(s) },
      ]);
    else
      bars.set("deleted", said, [
        { label: "Keep it", run: () => keepIt(s) },
        { label: "Close", run: () => closeDeleted(s) },
      ]);
  }

  function unblock(s: Session) {
    if (s.blocked) bars.clear(s.blocked);
    s.blocked = null;
  }

  /** Keep mine: this tab's version written over the other tab's. */
  const keepMine = (s: Session) =>
    queued(async () => {
      if (session !== s || s.blocked !== "conflict") return;
      unblock(s);
      s.dirty = true;
      await saveOnce(true);
    });

  /**
   * Keep it: the note stored again, but only while nothing is stored under its ID. If it came
   * back meanwhile, the save is refused as a conflict and that bar shows instead.
   */
  const keepIt = (s: Session) =>
    queued(async () => {
      if (session !== s || s.blocked !== "deleted") return;
      unblock(s);
      s.dirty = true;
      await saveOnce("missing");
    });

  /** The conflict bar when the other tab's version could not be read: nothing is forced. */
  const UNREADABLE = "Changed in another tab. The stored notes could not be read; try again.";

  /** Shows the stored version of the open note, dropping this tab's edits. */
  function showStored(s: Session, note: NoteRecord) {
    s.rev = note.rev;
    s.created = note.created;
    s.dirty = false;
    pane.sync(note.title, note.text);
    showSave({ kind: "saved" });
    keepDraft();
  }

  /**
   * The note as stored now, read again: `note` undefined when it is gone; `ok` false when the
   * store could not be read, which is never taken for a deletion.
   */
  async function readStored(id: string): Promise<{ ok: false } | { ok: true; note?: NoteRecord }> {
    let loaded;
    try {
      loaded = await loadNotes();
    } catch {
      return { ok: false };
    }
    if (!loaded.ok) return { ok: false };
    state.notes = loaded.notes;
    return { ok: true, note: find(id) };
  }

  /** After Use theirs or a copy: theirs shown, or the bar that fits what the reload found. */
  function takeTheirs(s: Session, read: Awaited<ReturnType<typeof readStored>>) {
    if (session !== s) return;
    if (!read.ok) block(s, "conflict", UNREADABLE);
    else if (!read.note) block(s, "deleted");
    else {
      unblock(s);
      showStored(s, read.note);
    }
  }

  const useTheirs = (s: Session) =>
    queued(async () => {
      if (session !== s || s.blocked !== "conflict") return;
      takeTheirs(s, await readStored(s.id));
      o.renderList();
    });

  /** Save mine as a copy: this tab's version as a new note, then theirs shown here. */
  const saveCopy = (s: Session) =>
    queued(async () => {
      if (session !== s || s.blocked !== "conflict") return;
      const now = Date.now();
      const copy = {
        id: newId(),
        title: copyTitle(pane.title.value),
        text: pane.editor.text,
        created: now,
        updated: now,
        pinned: false,
      };
      try {
        const outcome = await saveNote(copy, 0);
        if (outcome.kind === "saved") upsert(outcome.note);
      } catch (error) {
        // The bar stays: the edits are still here, and still in the draft.
        pane.say(`Not saved — ${saveFailureReason(error)}`);
        return;
      }
      takeTheirs(s, await readStored(s.id));
      o.renderList();
    });

  /** Close on "Deleted in another tab": the edits dropped, no note open. */
  const closeDeleted = (s: Session) =>
    inTurn(async () => {
      if (session !== s) return;
      unblock(s);
      s.dirty = false;
      show(null);
    });

  function sync() {
    return queued(async () => {
      let loaded;
      try {
        loaded = await loadNotes();
      } catch {
        return;
      }
      // Written by a newer version elsewhere: this tab keeps what it has; its saves will say so.
      if (!loaded.ok) return;
      state.notes = loaded.notes;
      const s = session;
      if (s && storage) {
        const action = syncOpen(s, loaded.notes);
        if (action.kind === "load") {
          if (s.blocked === "deleted") unblock(s);
          if (!s.blocked) showStored(s, action.note);
        } else if (action.kind === "none" && s.blocked === "deleted") {
          // Back as it was (an Undo in the other tab).
          unblock(s);
          showSave(restingState(s));
          if (s.dirty) saveSoon();
        } else if (action.kind === "deleted") block(s, "deleted");
        else if (action.kind === "conflict") {
          // Back at another rev while "Deleted in another tab" was up: that bar no longer fits.
          if (s.blocked === "deleted") unblock(s);
          // The save is refused and shows the conflict bar.
          if (!s.blocked) await saveOnce();
        }
      }
      o.renderList();
    });
  }

  // ---- Delete and Undo ----

  /**
   * Delete: the edits saved, then the record removed and read in one transaction, so Undo puts
   * back exactly what was stored. With another tab's change waiting, it does what leaving does
   * (focus the bar); with the note already deleted elsewhere, it is Close.
   */
  function deleteOpen() {
    if (!storage) return;
    return inTurn(async () => {
      const s = session;
      if (!s) return;
      if (s.blocked === "conflict") {
        bars.focus();
        return;
      }
      if (s.blocked === "deleted") {
        unblock(s);
        s.dirty = false;
        show(null);
        return;
      }
      saveSoon.cancel();
      const done = await queued(async () => {
        // Another tab's change found by a reload queued before this ran: its bar decides.
        if (s.blocked) return null;
        // Not saved (refused, or another tab's change found): nothing is deleted.
        if (!(await saveOnce())) return null;
        const order = o.shown();
        const at = order.findIndex((n) => n.id === s.id);
        let gone: NoteRecord | null;
        try {
          gone = await deleteNote(s.id);
        } catch (error) {
          showSave({ kind: "failed", reason: saveFailureReason(error) });
          return null;
        }
        state.notes = state.notes.filter((n) => n.id !== s.id);
        // The note below it in the list, or above when it was the last.
        const near = order[at + 1] ?? order[at - 1];
        return { gone, next: near && find(near.id) };
      });
      if (!done) {
        if (session?.blocked) bars.focus();
        return;
      }
      if (state.prefs.lastNote === s.id) o.setPrefs({ lastNote: null });
      s.dirty = false;
      unblock(s);
      if (done.next) show(sessionOf(done.next), done.next.title, done.next.text);
      else {
        show(null);
        o.onEmpty();
      }
      // A new note never stored leaves nothing to put back.
      if (done.gone) undoBar(done.gone);
      else bars.clear("info");
    });
  }

  function undoBar(note: NoteRecord, problem?: string) {
    const name = displayTitle(note).text;
    bars.set("info", problem ?? `Deleted “${name}”`, [{ label: "Undo", run: () => undo(note) }]);
  }

  /**
   * Puts a deleted note back exactly, ID and dates included, and opens it. A note stored again
   * under its ID meanwhile (Keep it in another tab) is opened as it is, not written over.
   */
  function undo(note: NoteRecord) {
    return inTurn(async () => {
      const back = await queued(async () => {
        try {
          const stored = await restoreNote(note);
          upsert(stored);
          return stored;
        } catch (error) {
          undoBar(
            note,
            `Could not put “${displayTitle(note).text}” back — ${saveFailureReason(error)}`
          );
          return null;
        }
      });
      if (!back) return;
      bars.clear("info");
      if (await leave()) show(sessionOf(back), back.title, back.text);
      else o.renderList();
    });
  }

  // ---- Leaving the page, and starting ----

  function pageHide(persisted: boolean) {
    // The draft first, at once: the save may not finish before the page goes.
    if (session?.dirty) keepDraft();
    void saveNow();
    // A page kept in the back-forward cache comes back with the note still open.
    if (!persisted && session?.fresh && session.rev > 0 && isEmpty())
      void deleteNote(session.id).catch(() => {});
  }

  function start(draft: NotesDraft | null) {
    const opened = restoreOpen({
      draft,
      notes: state.notes,
      lastNote: state.prefs.lastNote,
      sort: state.prefs.sort,
      storage,
      now: Date.now(),
      newId,
    });
    if (!opened) {
      show(null);
      return;
    }
    const { title, text, ...rest } = opened;
    show({ ...rest, blocked: null }, title, text);
    // Unsaved edits from before a reload: saved again against the rev they had.
    if (opened.dirty) void saveNow();
  }

  return {
    get openId() {
      return session?.id ?? null;
    },
    keepDraft,
    saveNow,
    inQueue: queued,
    changed,
    openNote,
    newNote,
    deleteOpen,
    tick,
    pin,
    current,
    stuck: () =>
      storage && !!session?.dirty && (session.blocked !== null || saveState.kind === "failed"),
    unstored: () => session !== null && session.rev === 0 && !isEmpty(),
    sync,
    pageHide,
    start,
  };
}
