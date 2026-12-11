/**
 * The running app: the notes as stored, the open note and its saving, the search, the view, the
 * header and the keys. The list (`list.ts`) and the note (`note-pane.ts`) draw and report; this
 * decides. Without storage it keeps one note in the tab's draft and nothing else.
 */
import {
  bindMenu,
  bindSwitch,
  byId,
  composing,
  debounce,
  downloadText,
  readDraft,
  setOn,
  setPressed,
} from "@tools/ui";
import { DRAFT_VERSION, type NotesDraft, readNotesDraft, writeNotesDraft } from "./lib/draft.js";
import { newId } from "./lib/format.js";
import { isNewNoteKey } from "./lib/keys.js";
import { saveFailureReason, storageLines, textBytes } from "./lib/page.js";
import { loadPrefs, type Prefs, savePrefs } from "./lib/prefs.js";
import type { SaveOutcome } from "./lib/records.js";
import { matches, queryWords, sortNotes, type Sort } from "./lib/search.js";
import { noteMarkdown } from "./lib/transfer.js";
import type { NoteRecord, View } from "./lib/types.js";
import { createBar, createList } from "./list.js";
import { createNotePane, type SaveState } from "./note-pane.js";
import { tickEdit } from "./preview.js";
import { deleteNote, saveNote } from "./store.js";

/** How long typing pauses before the note is saved. */
const SAVE_DELAY = 500;

const VIEWS: readonly View[] = ["edit", "split", "preview"];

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
}

export interface StartOptions {
  notes: NoteRecord[];
  /** False when the browser has no IndexedDB: one note, kept in the tab's draft only. */
  storage: boolean;
}

export function startApp({ notes: initial, storage }: StartOptions): void {
  let notes = [...initial];
  let prefs: Prefs = loadPrefs();
  const stored = readDraft("notes", DRAFT_VERSION);
  const draft = stored.error ? null : readNotesDraft(stored.value);
  let view: View = draft?.view ?? prefs.view;
  let query = draft?.search ?? "";
  let words = queryWords(query);
  let session: Session | null = null;
  let saveState: SaveState = { kind: "none" };
  const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform);

  const main = byId("app");
  const listButton = byId<HTMLButtonElement>("list-button");
  const newButton = byId<HTMLButtonElement>("new-button");

  const bar = createBar();

  const list = createList({
    onOpen: (id) => void openNote(id),
    onSearch: (q) => {
      query = q;
      words = queryWords(q);
      renderList();
      keepDraft();
    },
    onLeaveSearch: () => pane.focusNote(),
    onNew: () => void newNote(),
    onImport: () => importFiles(),
    onExportAll: () => exportAllNotes(),
  });

  const pane = createNotePane({
    onTitle: () => {
      if (session) list.showTitle(session.id, { title: pane.title.value, text: pane.editor.text });
      changed();
    },
    onText: () => {
      pane.clearMarks();
      changed();
    },
    onTick: tick,
    onRetry: () => void saveNow(),
    menu: {
      download: downloadNote,
      copyMarkdown,
      copyFormatted,
      remove: () => deleteOpenNote(),
    },
    images: () => prefs.images,
    keys: [{ key: "Escape", run: () => pane.clearMarks() }],
  });

  const find = (id: string) => notes.find((n) => n.id === id);

  function setPrefs(change: Partial<Prefs>) {
    prefs = { ...prefs, ...change };
    savePrefs(prefs);
  }

  // ---- Drawing ----

  function renderList() {
    const shown = words.length ? notes.filter((n) => matches(n, words)) : notes;
    list.render({
      notes: sortNotes(shown, prefs.sort),
      openId: session?.id ?? null,
      words,
      total: notes.length,
      lastExport: prefs.lastExport,
      storage,
    });
  }

  function showSave(state: SaveState) {
    saveState = state;
    pane.setSave(state);
  }

  /**
   * Keeps the tab's draft: the open note, its base rev, the view and the search, and the title
   * and text while they are not saved (always, without storage: the draft is all there is).
   */
  function keepDraft() {
    const d: NotesDraft = {
      id: session && session.rev > 0 ? session.id : null,
      rev: session?.rev ?? 0,
      view,
      search: query,
    };
    if (session && (session.dirty || !storage)) {
      d.title = pane.title.value;
      d.text = pane.editor.text;
    }
    pane.setDraftKept(writeNotesDraft(d).kept);
  }

  // ---- Saving ----

  const saveSoon = debounce(() => void saveNow(), SAVE_DELAY);
  /** Saves run one at a time, each on the note as it is when its turn comes. */
  let queue: Promise<unknown> = Promise.resolve();

  /** Saves the open note's edits now. Resolves false when they could not be saved. */
  function saveNow(): Promise<boolean> {
    saveSoon.cancel();
    const run = queue.then(saveOnce);
    queue = run.catch(() => {});
    return run;
  }

  async function saveOnce(): Promise<boolean> {
    const s = session;
    if (!s || !s.dirty) return true;
    // The draft holds the edits until the store has them.
    keepDraft();
    if (!storage) {
      s.dirty = false;
      return true;
    }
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
        },
        s.rev
      );
    } catch (error) {
      s.dirty = true;
      showSave({ kind: "failed", reason: saveFailureReason(error) });
      return false;
    }
    if (outcome.kind !== "saved") {
      s.dirty = true;
      saveRefused(outcome);
      return false;
    }
    s.rev = outcome.note.rev;
    const saved = outcome.note;
    notes = find(s.id) ? notes.map((n) => (n.id === s.id ? saved : n)) : [...notes, saved];
    if (prefs.lastNote !== s.id) setPrefs({ lastNote: s.id });
    // A change typed while it saved is saved after its own pause.
    showSave(s.dirty ? { kind: "saving" } : { kind: "saved" });
    if (!s.dirty) keepDraft();
    renderList();
    return true;
  }

  /** The title or text changed: saved after a pause, or at once for a note not yet stored. */
  function changed() {
    const s = session;
    if (!s) return;
    s.dirty = true;
    if (saveState.kind === "saved" || saveState.kind === "none")
      showSave(storage ? { kind: "saving" } : { kind: "none" });
    // Not at every key while the store refuses: then the pause, as for any note.
    if (storage && s.rev === 0 && saveState.kind !== "failed") void saveNow();
    else saveSoon();
  }

  const isEmpty = () => pane.title.value.trim() === "" && pane.editor.text.trim() === "";

  /**
   * Before another note opens: the edits saved (false, and the note stays, when they cannot be),
   * and a new note left with no title and no text dropped.
   */
  async function leave(): Promise<boolean> {
    const s = session;
    if (!s) return true;
    if (!(await saveNow())) return false;
    if (s.fresh && isEmpty() && s.rev > 0) {
      try {
        await deleteNote(s.id);
        notes = notes.filter((n) => n.id !== s.id);
        if (prefs.lastNote === s.id) setPrefs({ lastNote: null });
      } catch {
        // Left in the list as "Untitled"; it can be deleted from there.
      }
    }
    return true;
  }

  /** Opening notes runs one at a time, each after the one before has been left. */
  let opening: Promise<unknown> = Promise.resolve();
  const inTurn = (run: () => Promise<void>) => {
    opening = opening.then(run).catch(() => {});
    return opening;
  };

  /** Puts a note in the pane. */
  function show(s: Session, title: string, text: string) {
    session = s;
    pane.open(title, text);
    pane.setOpen(true);
    showSave(
      s.dirty && storage
        ? { kind: "saving" }
        : s.rev > 0 && storage
          ? { kind: "saved" }
          : { kind: "none" }
    );
    if (s.rev > 0 && prefs.lastNote !== s.id) setPrefs({ lastNote: s.id });
    keepDraft();
    renderList();
  }

  const sessionOf = (note: NoteRecord): Session => ({
    id: note.id,
    rev: note.rev,
    created: note.created,
    fresh: false,
    dirty: false,
  });

  function openNote(id: string) {
    return inTurn(async () => {
      if (session?.id === id) {
        if (words.length) pane.markWords(words);
        return;
      }
      if (!(await leave())) return;
      const note = find(id);
      if (!note) return;
      show(sessionOf(note), note.title, note.text);
      // Opened from a search: its matches are marked, the first selected.
      if (words.length) pane.markWords(words);
    });
  }

  function newNote() {
    if (!storage) return;
    return inTurn(async () => {
      if (!(await leave())) return;
      const now = Date.now();
      show({ id: newId(), rev: 0, created: now, fresh: true, dirty: false }, "", "");
      // There is nothing to preview yet.
      setView("edit", false);
      pane.title.focus();
    });
  }

  function tick(at: number, checked: boolean) {
    if (!session) return;
    const text = pane.editor.text;
    if (pane.preview.renderedText !== text) pane.renderNow();
    const edit = tickEdit(text, at, checked);
    if (!edit) return;
    pane.editor.setText(text.slice(0, edit.from) + edit.insert + text.slice(edit.to), "edit");
    pane.renderNow();
    void saveNow();
  }

  function currentRecord(): NoteRecord | null {
    if (!session) return null;
    return {
      id: session.id,
      title: pane.title.value,
      text: pane.editor.text,
      created: session.created,
      updated: Date.now(),
      rev: session.rev,
    };
  }

  function downloadNote() {
    const note = currentRecord();
    if (!note) return;
    const file = noteMarkdown(note);
    downloadText(file.filename, file.text, "text/markdown");
  }

  // ---- Part B: other tabs, delete with undo, import and export, copying ----

  /**
   * A save found the note changed (`conflict`) or deleted (`deleted`) in another tab. The edits
   * stay in the pane and the draft; part B shows the bar that resolves it.
   */
  function saveRefused(_outcome: Exclude<SaveOutcome, { kind: "saved" }>) {
    showSave({ kind: "refused" });
  }
  function deleteOpenNote() {}
  function copyMarkdown() {}
  function copyFormatted() {}
  function importFiles() {}
  function exportAllNotes() {}

  // ---- Views and the list ----

  const viewButtons = VIEWS.map((v) => byId<HTMLButtonElement>(`view-${v}`));

  function setView(next: View, remember = true) {
    view = next;
    pane.setView(next);
    for (const b of viewButtons) setPressed(b, b.dataset.view === next);
    if (remember && prefs.view !== next) setPrefs({ view: next });
    keepDraft();
  }
  for (const b of viewButtons) b.addEventListener("click", () => setView(b.dataset.view as View));

  function showList(shown: boolean) {
    main.classList.toggle("notes-list-hidden", !shown);
    setPressed(listButton, shown);
  }
  listButton.addEventListener("click", () => {
    setPrefs({ list: !prefs.list });
    showList(prefs.list);
  });

  newButton.addEventListener("click", () => void newNote());

  // ---- Settings ----

  const sortItems = [...document.querySelectorAll<HTMLButtonElement>("[data-sort]")];
  const showSort = () => {
    for (const b of sortItems)
      b.setAttribute("aria-checked", String(b.dataset.sort === prefs.sort));
  };
  for (const b of sortItems)
    b.addEventListener("click", () => {
      setPrefs({ sort: b.dataset.sort as Sort });
      showSort();
      renderList();
    });

  const imagesSwitch = byId("images-switch");
  setOn(imagesSwitch, prefs.images);
  bindSwitch(imagesSwitch, (on) => {
    setPrefs({ images: on });
    pane.renderNow();
  });

  const storageLine = byId("storage-line");
  async function showStorage() {
    let usage: number | null = null;
    let persisted: boolean | null = null;
    try {
      usage = (await navigator.storage?.estimate?.())?.usage ?? null;
    } catch {
      // Not said.
    }
    try {
      persisted = (await navigator.storage?.persisted?.()) ?? null;
    } catch {
      // Not said.
    }
    const lines = storage
      ? storageLines({ usage, notes: textBytes(notes), persisted })
      : ["This browser is not keeping notes."];
    storageLine.replaceChildren(
      ...lines.map((line) => Object.assign(document.createElement("p"), { textContent: line }))
    );
  }
  bindMenu(byId("settings-button"), byId("settings-menu"), {
    align: "end",
    onOpen: () => void showStorage(),
  });

  // ---- Keys and leaving the page ----

  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || composing(e)) return;
    if (isNewNoteKey(e, mac)) {
      e.preventDefault();
      void newNote();
      return;
    }
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (!mod || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    if (key === "s") {
      // Save now, and keep the browser's Save page dialog away.
      e.preventDefault();
      void saveNow();
    } else if (key === "k") {
      e.preventDefault();
      if (!prefs.list) {
        setPrefs({ list: true });
        showList(true);
      }
      list.focusSearch();
    } else if (key === "e" && session) {
      e.preventDefault();
      setView(view === "preview" ? "edit" : "preview");
      pane.focusNote();
    }
  });

  window.addEventListener("blur", () => void saveNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void saveNow();
  });
  window.addEventListener("pagehide", () => {
    // The draft first, at once: the save may not finish before the page goes.
    if (session?.dirty) keepDraft();
    void saveNow();
    if (session?.fresh && session.rev > 0 && isEmpty()) void deleteNote(session.id);
  });

  // ---- Start ----

  showList(prefs.list);
  showSort();
  list.setQuery(query);
  setView(view, false);
  newButton.disabled = !storage;

  /** The note this tab had open, with its unsaved edits, or the last note, or the first. */
  function start() {
    const edits = draft && (draft.title !== undefined || draft.text !== undefined);
    if (!storage) {
      show(
        { id: newId(), rev: 0, created: Date.now(), fresh: false, dirty: false },
        draft?.title ?? "",
        draft?.text ?? ""
      );
      bar.show("This browser is not keeping notes. Download to keep this one.", [
        { label: "Download .md", icon: "export", run: downloadNote },
      ]);
      return;
    }
    const mine = draft?.id ? find(draft.id) : undefined;
    if (draft && edits) {
      // Unsaved edits from before a reload: shown, and saved again against the rev they had.
      const s: Session = mine
        ? { ...sessionOf(mine), rev: draft.rev }
        : {
            id: draft.id ?? newId(),
            rev: draft.id ? draft.rev : 0,
            created: Date.now(),
            fresh: !draft.id,
            dirty: true,
          };
      if (mine) s.dirty = true;
      show(s, draft.title ?? mine?.title ?? "", draft.text ?? mine?.text ?? "");
      void saveNow();
      return;
    }
    const open =
      mine ??
      (prefs.lastNote ? find(prefs.lastNote) : undefined) ??
      sortNotes(notes, prefs.sort)[0];
    if (open) show(sessionOf(open), open.title, open.text);
    else {
      pane.setOpen(false);
      renderList();
      keepDraft();
    }
  }
  start();
}
