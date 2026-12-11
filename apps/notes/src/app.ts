/**
 * The running app: the notes as stored, the prefs, the search and the view; the header, Settings
 * and the keys; and the wiring between the list (`list.ts`), the note (`note-pane.ts`), the open
 * note's saving (`session.ts`) and files in and out (`files.ts`). Without storage it keeps one
 * note in the tab's draft and nothing else.
 */
import {
  bindMenu,
  bindSwitch,
  byId,
  composing,
  onFileDrop,
  readDraft,
  setOn,
  setPressed,
} from "@tools/ui";
import { createFiles } from "./files.js";
import { DRAFT_VERSION, readNotesDraft } from "./lib/draft.js";
import { isNewNoteKey } from "./lib/keys.js";
import { storageLines, textBytes } from "./lib/page.js";
import { loadPrefs, type Prefs, savePrefs } from "./lib/prefs.js";
import { matches, queryWords, sortNotes, type Sort } from "./lib/search.js";
import type { NoteRecord, View } from "./lib/types.js";
import { createBars, createList } from "./list.js";
import { createNotePane } from "./note-pane.js";
import { type AppState, createSession } from "./session.js";
import { onNotesChange } from "./store.js";

const VIEWS: readonly View[] = ["edit", "split", "preview"];

export interface StartOptions {
  notes: NoteRecord[];
  /** False when the browser has no IndexedDB: one note, kept in the tab's draft only. */
  storage: boolean;
}

export function startApp({ notes, storage }: StartOptions): void {
  const prefs = loadPrefs();
  const stored = readDraft("notes", DRAFT_VERSION);
  const draft = stored.error ? null : readNotesDraft(stored.value);
  const query = draft?.search ?? "";
  const state: AppState = {
    storage,
    notes: [...notes],
    prefs,
    view: draft?.view ?? prefs.view,
    query,
    words: queryWords(query),
  };
  const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform);

  const main = byId("app");
  const listButton = byId<HTMLButtonElement>("list-button");
  const newButton = byId<HTMLButtonElement>("new-button");

  const bars = createBars();

  const list = createList({
    onOpen: (id) => void session.openNote(id),
    onSearch: (q) => {
      state.query = q;
      state.words = queryWords(q);
      renderList();
      session.keepDraft();
    },
    onLeaveSearch: () => pane.focusNote(),
    onNew: () => void session.newNote(),
    onImport: () => void files.importFiles(),
    onExportAll: () => void files.exportAllNotes(),
  });

  const pane = createNotePane({
    onTitle: () => {
      const id = session.openId;
      if (id) list.showTitle(id, { title: pane.title.value, text: pane.editor.text });
      session.changed();
    },
    onText: () => {
      pane.clearMarks();
      session.changed();
    },
    onTick: (at, checked) => session.tick(at, checked),
    onRetry: () => void session.saveNow(),
    menu: {
      download: () => files.downloadNote(),
      copyMarkdown: () => void files.copyMarkdown(),
      copyFormatted: () => void files.copyFormatted(),
      remove: () => void session.deleteOpen(),
    },
    images: () => state.prefs.images,
    keys: [{ key: "Escape", run: () => pane.clearMarks() }],
  });

  function setPrefs(change: Partial<Prefs>) {
    state.prefs = { ...state.prefs, ...change };
    savePrefs(state.prefs);
  }

  /** The rows the list shows, filtered by the search and sorted. */
  const shown = () =>
    sortNotes(
      state.words.length ? state.notes.filter((n) => matches(n, state.words)) : state.notes,
      state.prefs.sort
    );

  function renderList() {
    list.render({
      notes: shown(),
      openId: session.openId,
      words: state.words,
      total: state.notes.length,
      lastExport: state.prefs.lastExport,
      storage,
    });
  }

  const session = createSession({ state, pane, bars, setPrefs, setView, renderList, shown });
  const files = createFiles({ state, session, pane, bars, setPrefs, renderList });

  // ---- Views and the list ----

  const viewButtons = VIEWS.map((v) => byId<HTMLButtonElement>(`view-${v}`));

  function setView(next: View, remember = true) {
    state.view = next;
    pane.setView(next);
    for (const b of viewButtons) setPressed(b, b.dataset.view === next);
    if (remember && state.prefs.view !== next) setPrefs({ view: next });
    session.keepDraft();
  }
  for (const b of viewButtons) b.addEventListener("click", () => setView(b.dataset.view as View));

  function showList(on: boolean) {
    main.classList.toggle("notes-list-hidden", !on);
    setPressed(listButton, on);
  }
  listButton.addEventListener("click", () => {
    setPrefs({ list: !state.prefs.list });
    showList(state.prefs.list);
  });

  newButton.title = mac ? "New note (⌘⌥N)" : "New note (Ctrl+Alt+N)";
  newButton.addEventListener("click", () => void session.newNote());

  // Files dropped on the list are imported.
  if (storage) onFileDrop(byId("list-pane"), (dropped) => void files.importFiles(dropped));

  // ---- Settings ----

  const sortItems = [...document.querySelectorAll<HTMLButtonElement>("[data-sort]")];
  const showSort = () => {
    for (const b of sortItems)
      b.setAttribute("aria-checked", String(b.dataset.sort === state.prefs.sort));
  };
  for (const b of sortItems)
    b.addEventListener("click", () => {
      setPrefs({ sort: b.dataset.sort as Sort });
      showSort();
      renderList();
    });

  const imagesSwitch = byId("images-switch");
  setOn(imagesSwitch, state.prefs.images);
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
      ? storageLines({ usage, notes: textBytes(state.notes), persisted })
      : ["This browser is not keeping notes."];
    storageLine.replaceChildren(
      ...lines.map((line) => Object.assign(document.createElement("p"), { textContent: line }))
    );
  }
  bindMenu(byId("settings-button"), byId("settings-menu"), {
    align: "end",
    onOpen: () => void showStorage(),
  });

  // ---- Keys, other tabs and leaving the page ----

  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || composing(e)) return;
    if (isNewNoteKey(e, mac)) {
      e.preventDefault();
      void session.newNote();
      return;
    }
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (!mod || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    if (key === "s") {
      // Save now, and keep the browser's Save page dialog away.
      e.preventDefault();
      void session.saveNow();
    } else if (key === "k") {
      e.preventDefault();
      if (!state.prefs.list) {
        setPrefs({ list: true });
        showList(true);
      }
      list.focusSearch();
    } else if (key === "e" && session.openId) {
      e.preventDefault();
      setView(state.view === "preview" ? "edit" : "preview");
      pane.focusNote();
    }
  });

  if (storage) onNotesChange(() => void session.sync());
  window.addEventListener("blur", () => void session.saveNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void session.saveNow();
    else if (storage) void session.sync();
  });
  window.addEventListener("pagehide", (e) => session.pageHide(e.persisted));
  window.addEventListener("pageshow", (e) => {
    // Back from the back-forward cache: other tabs may have changed what is open.
    if (e.persisted && storage) void session.sync();
  });

  // ---- Start ----

  showList(state.prefs.list);
  showSort();
  list.setQuery(query);
  setView(state.view, false);
  newButton.disabled = !storage;
  // Without a store there is nothing to delete from; the note stays until the tab closes.
  byId<HTMLButtonElement>("delete-item").hidden = !storage;
  if (!storage)
    bars.set("storage", "This browser is not keeping notes. Download to keep this one.", [
      { label: "Download .md", icon: "export", run: () => files.downloadNote() },
    ]);
  session.start(draft);
}
