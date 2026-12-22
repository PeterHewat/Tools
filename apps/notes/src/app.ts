/**
 * The running app: the notes as stored, the prefs, the search and the view; the header, Settings
 * and the keys; the layouts by width (the list beside the note, as a drawer, or the phone's one
 * screen at a time with its history entries); and the wiring between the list (`list.ts`), the
 * note (`note-pane.ts`), the open note's saving (`session.ts`) and files in and out
 * (`files.ts`). Without storage it keeps one note in the tab's draft and nothing else.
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
import {
  DRAWER,
  isNoteEntry,
  type Layout,
  PHONE,
  type Screen,
  screenFor,
  shownView,
  SPLIT,
} from "./lib/layout.js";
import { noStorageMessage, storageLines, textBytes } from "./lib/page.js";
import { readPrefs, type Prefs, writePrefs } from "./lib/prefs.js";
import { matches, queryWords, sortNotes, type Sort } from "./lib/search.js";
import type { NoteRecord, PhoneView, View } from "./lib/types.js";
import { createBars, createList } from "./list.js";
import { createNotePane } from "./note-pane.js";
import { type AppState, createSession } from "./session.js";
import { onNotesChange } from "./store.js";

const VIEWS: readonly View[] = ["edit", "split", "preview"];

export interface StartOptions {
  notes: NoteRecord[];
  /** False when the browser has no IndexedDB: one note, kept in the tab's draft only. */
  storage: boolean;
  /** Why the store could not be opened, when `storage` is false. */
  storageError?: unknown;
}

export function startApp({ notes, storage, storageError }: StartOptions): void {
  const prefs = readPrefs();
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

  // After a bar's button goes with its message: the note when it is on the screen, else the list.
  const bars = createBars(() => {
    if (session.openId && noteShown()) pane.focusNote();
    else if (layout() === "phone" || state.prefs.list) list.focusRow();
    else listButton.focus();
  });

  const list = createList({
    onOpen: (id) => void openFromList(id),
    onSearch: (q) => {
      state.query = q;
      state.words = queryWords(q);
      renderList();
      session.keepDraft();
    },
    onLeaveSearch: () => {
      if (drawerOpen) setDrawer(false, true);
      else if (noteShown()) pane.focusNote();
    },
    onNew: () => void newNote(),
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
      pin: () => void session.pin(!session.current()?.pinned),
    },
    images: () => state.prefs.images,
    keys: [{ key: "Escape", run: () => pane.closeFind() || pane.clearMarks() }],
    showText: () => (layout() === "phone" ? setPhoneView("edit") : setView("edit")),
  });

  function setPrefs(change: Partial<Prefs>) {
    state.prefs = { ...state.prefs, ...change };
    // Over what is stored, not this tab's copy of it: another tab may have changed the rest.
    writePrefs({ ...readPrefs(), ...change });
  }

  /** The rows the list shows, filtered by the search and sorted. */
  const shown = () =>
    sortNotes(
      state.words.length ? state.notes.filter((n) => matches(n, state.words)) : state.notes,
      state.prefs.sort
    );

  function renderList() {
    pane.setPinned(session.current()?.pinned ?? false);
    list.render({
      notes: shown(),
      openId: session.openId,
      words: state.words,
      total: state.notes.length,
      unstored: session.unstored(),
      lastExport: state.prefs.lastExport,
      storage,
    });
  }

  const session = createSession({
    state,
    pane,
    bars,
    setPrefs,
    setView,
    renderList,
    onShow: followOpen,
    onEmpty: () => newButton.focus(),
    shown,
  });
  const files = createFiles({ state, session, pane, bars, setPrefs, renderList });

  // ---- Widths ----

  // The same widths as styles.css's media queries (lib/layout.ts).
  const phoneQuery = matchMedia(`(width < ${PHONE}px)`);
  const drawerQuery = matchMedia(`(width < ${DRAWER}px)`);
  const layout = (): Layout =>
    phoneQuery.matches ? "phone" : drawerQuery.matches ? "drawer" : "wide";
  let drawerOpen = false;
  let screen: Screen = "list";
  /** The view the open note shows on a phone. */
  let phoneView: PhoneView = state.prefs.phoneView;
  /** False on the phone's list screen, where the note is out of sight. */
  const noteShown = () => layout() !== "phone" || screen === "note";
  const notePane = byId("note-pane");
  let splitRoom = notePane.getBoundingClientRect().width >= SPLIT;

  // ---- Views and the list ----

  const viewButtons = VIEWS.map((v) => byId<HTMLButtonElement>(`view-${v}`));
  const splitButton = viewButtons[VIEWS.indexOf("split")];
  const previewToggle = byId<HTMLButtonElement>("preview-toggle");

  /** The note in the view its width allows, and the buttons saying which. */
  function showView() {
    const shownNow = shownView({ layout: layout(), view: state.view, phoneView, splitRoom });
    pane.setView(shownNow);
    for (const b of viewButtons) setPressed(b, b.dataset.view === shownNow);
    splitButton.hidden = !splitRoom;
    setPressed(previewToggle, phoneView === "preview");
  }

  function setView(next: View, remember = true) {
    state.view = next;
    if (remember && state.prefs.view !== next) setPrefs({ view: next });
    showView();
    session.keepDraft();
  }
  for (const b of viewButtons) b.addEventListener("click", () => setView(b.dataset.view as View));

  /** The phone's Edit or Preview, kept for the next note opened there. */
  function setPhoneView(next: PhoneView) {
    phoneView = next;
    if (state.prefs.phoneView !== next) setPrefs({ phoneView: next });
    showView();
  }
  previewToggle.addEventListener("click", () =>
    setPhoneView(phoneView === "preview" ? "edit" : "preview")
  );

  // The note area's width decides whether Split has room (the container query in styles.css).
  new ResizeObserver(([entry]) => {
    const room = entry.contentRect.width >= SPLIT;
    if (room === splitRoom) return;
    splitRoom = room;
    showView();
  }).observe(notePane);

  /** List is pressed while the list shows: beside the note, as the open drawer. */
  function showListPressed() {
    const l = layout();
    setPressed(listButton, l === "wide" ? state.prefs.list : l === "drawer" && drawerOpen);
  }

  function showList(on: boolean) {
    main.classList.toggle("notes-list-hidden", !on);
    showListPressed();
  }

  const bar = byId("bar");
  /**
   * The drawer opens with focus on the open note's row; closing hands focus back to List. While
   * it is open the note and the bar under the shade are inert, so focus cannot wander behind it.
   */
  function setDrawer(open: boolean, focusList = false) {
    drawerOpen = open;
    main.classList.toggle("notes-drawer-open", open);
    notePane.inert = open;
    bar.inert = open;
    showListPressed();
    if (open) list.focusRow();
    else if (focusList) listButton.focus();
  }
  // A tap on the shade over the note (main's own ::after) closes the drawer.
  main.addEventListener("click", (e) => {
    if (drawerOpen && e.target === main) setDrawer(false, true);
  });
  // So does reaching the header's other controls (theme, Settings, Help), by tap or by Tab; List
  // itself toggles it. A tap that leaves focus where it was (Safari's buttons) still counts.
  const header = document.querySelector<HTMLElement>("[data-tools-header]")!;
  const leaveDrawer = (e: Event) => {
    if (drawerOpen && !listButton.contains(e.target as Node)) setDrawer(false);
  };
  header.addEventListener("focusin", leaveDrawer);
  header.addEventListener("click", leaveDrawer);

  function setScreen(next: Screen) {
    screen = next;
    document.body.dataset.screen = next;
    showListPressed();
  }

  /**
   * On a phone the note just opened takes the screen, in the view given, as a history entry the
   * browser's Back returns from.
   */
  function toNote(view: PhoneView) {
    if (layout() !== "phone") return;
    phoneView = view;
    showView();
    const entry = { notesNote: session.openId };
    if (screen === "note") history.replaceState(entry, "");
    else history.pushState(entry, "");
    setScreen("note");
  }

  /** Back to the phone's list, leaving the note's history entry; focus on the note's row. */
  function toList() {
    const was = screen;
    setScreen("list");
    if (layout() === "phone") list.focusRow();
    if (was === "note" && isNoteEntry(history.state)) history.back();
  }
  window.addEventListener("popstate", () => {
    const was = screen;
    setScreen(screenFor(history.state, session.openId));
    if (was === "note" && screen === "list" && layout() === "phone") list.focusRow();
  });

  /** The session put another note in the pane, or none: the phone's entry follows. */
  function followOpen() {
    if (screen !== "note") return;
    if (session.openId === null) toList();
    else if (isNoteEntry(history.state) && history.state.notesNote !== session.openId)
      history.replaceState({ notesNote: session.openId }, "");
  }

  async function openFromList(id: string) {
    // From the drawer, the bar may need to take focus if the open note cannot be left.
    if (drawerOpen) bar.inert = false;
    await session.openNote(id);
    // Not opened: the bar about the open note's edits has taken focus, or the status line says
    // the save failed. The drawer closes so neither is hidden behind it.
    if (session.openId !== id) {
      if (drawerOpen) setDrawer(false, !bar.contains(document.activeElement));
      return;
    }
    if (drawerOpen) setDrawer(false, true);
    toNote(state.prefs.phoneView);
  }

  async function newNote() {
    if (!storage) return;
    if (drawerOpen) setDrawer(false);
    const phone = layout() === "phone";
    const from = screen;
    const fromView = phoneView;
    const was = session.openId;
    // On the screen before the title field takes focus; a new note opens in Edit.
    if (phone) {
      phoneView = "edit";
      setScreen("note");
    }
    await session.newNote();
    if (!phone || from === "note") return;
    // Refused: the open note's bar waits for a choice and has taken focus. Back as it was.
    if (session.openId === null || session.openId === was) {
      phoneView = fromView;
      showView();
      setScreen(from);
    } else history.pushState({ notesNote: session.openId }, "");
  }

  listButton.addEventListener("click", () => {
    const l = layout();
    if (l === "wide") {
      setPrefs({ list: !state.prefs.list });
      showList(state.prefs.list);
    } else if (l === "drawer") setDrawer(!drawerOpen);
    else toList();
  });

  newButton.title = mac ? "New note (⌘⌥N)" : "New note (Ctrl+Alt+N)";
  newButton.addEventListener("click", () => void newNote());

  // Files dropped anywhere on the page are imported: the list is hidden on a phone, and a file
  // let fall on the editor or preview would otherwise be opened by the browser in place of Notes.
  if (storage) onFileDrop(document.body, (dropped) => void files.importFiles(dropped));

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
  const settingsMenu = byId("settings-menu");
  const moreMenu = byId("more-menu");
  const settings = bindMenu(byId("settings-button"), settingsMenu, {
    align: "end",
    onOpen: () => void showStorage(),
  });
  const more = bindMenu(byId("more-button"), moreMenu, {
    align: "end",
    onOpen: () => void showStorage(),
  });
  /** On a phone the Settings cog folds into "⋯": its items move there, and back. */
  function placeSettings() {
    settings.close();
    more.close();
    const [from, to] = layout() === "phone" ? [settingsMenu, moreMenu] : [moreMenu, settingsMenu];
    to.append(...from.childNodes);
    // Tab goes through the header as it is seen: a phone has New note before List (styles.css).
    if (layout() === "phone") listButton.before(newButton);
    else listButton.after(newButton);
  }

  function changeLayout() {
    if (drawerOpen) setDrawer(false);
    placeSettings();
    showView();
    showListPressed();
  }
  phoneQuery.addEventListener("change", changeLayout);
  drawerQuery.addEventListener("change", changeLayout);

  // ---- Keys, other tabs and leaving the page ----

  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || composing(e)) return;
    if (e.key === "Escape" && drawerOpen) {
      e.preventDefault();
      setDrawer(false, true);
      return;
    }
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
      void session.saveNow();
    } else if (key === "k") {
      e.preventDefault();
      const l = layout();
      if (l === "phone") toList();
      else if (l === "drawer") setDrawer(true);
      else if (!state.prefs.list) {
        setPrefs({ list: true });
        showList(true);
      }
      list.focusSearch();
    } else if (key === "e" && session.openId && noteShown()) {
      e.preventDefault();
      if (layout() === "phone") setPhoneView(phoneView === "preview" ? "edit" : "preview");
      else setView(state.view === "preview" ? "edit" : "preview");
      pane.focusNote();
    }
  });

  if (storage) onNotesChange(() => void session.sync());
  window.addEventListener("blur", () => void session.saveNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void session.saveNow();
    else if (storage) void session.sync();
  });
  window.addEventListener("beforeunload", (e) => {
    // Edits the store refused, or that wait for a choice, are only in this tab's draft, which
    // closing the tab drops. Anything else typed starts saving here.
    if (session.stuck()) e.preventDefault();
    else void session.saveNow();
  });
  window.addEventListener("pagehide", (e) => session.pageHide(e.persisted));
  window.addEventListener("pageshow", (e) => {
    // Back from the back-forward cache: other tabs may have changed what is open.
    if (e.persisted && storage) void session.sync();
  });

  // ---- Start ----

  showList(state.prefs.list);
  showSort();
  placeSettings();
  list.setQuery(query);
  setView(state.view, false);
  newButton.disabled = !storage;
  // Without a store there is nothing to delete from; the note stays until the tab closes.
  byId<HTMLButtonElement>("delete-item").hidden = !storage;
  byId<HTMLButtonElement>("pin-item").hidden = !storage;
  if (!storage)
    bars.set("storage", noStorageMessage(storageError), [
      { label: "Download .md", icon: "export", run: () => files.downloadNote() },
    ]);
  session.start(draft);
  // A reload on a note's history entry comes back to that note; otherwise the list is first.
  setScreen(screenFor(history.state, session.openId));
  if (screen === "list" && isNoteEntry(history.state)) history.replaceState(null, "");
}
