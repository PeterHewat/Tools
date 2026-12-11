/**
 * The note list: the search field, the Notes menu (Import, Export all), one row per note, the
 * empty state and the footer; and the bar at the bottom of the page. It draws what the app gives
 * it and reports what the person picks.
 */
import { bindMenu, bindOneLine, byId, debounce, iconSvg } from "@tools/ui";
import { exportLine, rowLine } from "./lib/page.js";
import { displayTitle, listTime, type Range } from "./lib/search.js";
import type { NoteRecord } from "./lib/types.js";

/** How long typing in the search field pauses before the list narrows. */
const SEARCH_DELAY = 150;

export interface ListOptions {
  onOpen(id: string): void;
  /** The search changed, once typing paused. */
  onSearch(query: string): void;
  /** Escape in an empty search field: back to the note. */
  onLeaveSearch(): void;
  onNew(): void;
  onImport(): void;
  onExportAll(): void;
}

export interface ListState {
  /** The rows to show, filtered and in order. */
  notes: readonly NoteRecord[];
  openId: string | null;
  /** The search's folded words; rows show a snippet with them marked. */
  words: readonly string[];
  /** How many notes there are, searched or not. */
  total: number;
  lastExport: string | null;
  /** False when the browser keeps nothing: New note, Import and Export all are off. */
  storage: boolean;
}

export interface NoteList {
  render(state: ListState): void;
  /** The open note's row title follows the title field as it is typed. */
  showTitle(id: string, note: { title: string; text: string }): void;
  focusSearch(): void;
  setQuery(query: string): void;
}

/** Text with the ranges given wrapped in `<mark>`, built node by node. */
function marked(text: string, marks: readonly Range[]): Node[] {
  const out: Node[] = [];
  let at = 0;
  for (const m of marks) {
    if (m.from > at) out.push(document.createTextNode(text.slice(at, m.from)));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(m.from, m.to);
    out.push(mark);
    at = m.to;
  }
  if (at < text.length) out.push(document.createTextNode(text.slice(at)));
  return out;
}

function fillTitle(span: HTMLElement, note: { title: string; text: string }) {
  const shown = displayTitle(note);
  span.textContent = shown.text;
  span.classList.toggle("notes-row-fallback", shown.fallback);
}

export function createList(options: ListOptions): NoteList {
  const list = byId<HTMLUListElement>("note-list");
  const empty = byId("list-empty");
  const emptyText = byId("list-empty-text");
  const emptyActions = empty.querySelector<HTMLElement>(".notes-empty-actions")!;
  const footer = byId("list-footer");
  const search = bindOneLine(byId<HTMLTextAreaElement>("search"));
  const importItem = byId<HTMLButtonElement>("import-item");
  const exportItem = byId<HTMLButtonElement>("export-item");
  const emptyNew = byId<HTMLButtonElement>("empty-new");
  const emptyImport = byId<HTMLButtonElement>("empty-import");

  // ---- Search ----

  const searchSoon = debounce(() => options.onSearch(search.value), SEARCH_DELAY);
  search.addEventListener("input", searchSoon);
  search.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (search.value === "") {
      options.onLeaveSearch();
      return;
    }
    search.value = "";
    searchSoon.cancel();
    options.onSearch("");
  });

  // ---- The Notes menu and the empty state ----

  const { close } = bindMenu(byId("notes-menu-button"), byId("notes-menu"), { align: "end" });
  importItem.addEventListener("click", () => {
    close();
    options.onImport();
  });
  exportItem.addEventListener("click", () => {
    close();
    options.onExportAll();
  });
  emptyNew.addEventListener("click", () => options.onNew());
  emptyImport.addEventListener("click", () => options.onImport());

  // ---- Rows ----

  const rows = () => [...list.querySelectorAll<HTMLButtonElement>(".notes-row")];

  list.addEventListener("click", (e) => {
    const row = (e.target as Element).closest<HTMLElement>(".notes-row");
    if (row?.dataset.id) options.onOpen(row.dataset.id);
  });
  // Tab reaches the list; the arrow keys move through it.
  list.addEventListener("keydown", (e) => {
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (at === -1) return;
    const to =
      e.key === "ArrowDown"
        ? at + 1
        : e.key === "ArrowUp"
          ? at - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? all.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    all[Math.max(0, Math.min(to, all.length - 1))]?.focus();
  });

  function row(note: NoteRecord, state: ListState, now: Date): HTMLLIElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "notes-row";
    button.dataset.id = note.id;
    if (note.id === state.openId) button.setAttribute("aria-current", "true");
    const title = document.createElement("span");
    title.className = "notes-row-title";
    fillTitle(title, note);
    const time = document.createElement("span");
    time.className = "notes-row-time";
    time.textContent = listTime(note.updated, now);
    const line = rowLine(note, state.words);
    const snippet = document.createElement("span");
    snippet.className = "notes-row-snippet";
    snippet.append(...marked(line.text, line.marks));
    button.append(title, time, snippet);
    const li = document.createElement("li");
    li.append(button);
    return li;
  }

  return {
    render(state) {
      // A redraw keeps the row that had focus focused.
      const focused = list.contains(document.activeElement)
        ? (document.activeElement as HTMLElement).dataset.id
        : undefined;
      const now = new Date();
      list.replaceChildren(...state.notes.map((n) => row(n, state, now)));
      if (focused) list.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();

      const searching = state.words.length > 0;
      empty.hidden = state.notes.length > 0;
      list.hidden = state.notes.length === 0;
      emptyText.textContent =
        state.total === 0 ? "No notes yet." : searching ? "No note matches the search." : "";
      emptyActions.hidden = state.total > 0;
      emptyNew.disabled = !state.storage;
      emptyImport.disabled = !state.storage;
      importItem.disabled = !state.storage;
      exportItem.disabled = !state.storage || state.total === 0;
      footer.textContent = exportLine(state.lastExport);
    },
    showTitle(id, note) {
      const span = list.querySelector<HTMLElement>(
        `.notes-row[data-id="${CSS.escape(id)}"] .notes-row-title`
      );
      if (span) fillTitle(span, note);
    },
    focusSearch() {
      search.focus();
      search.select();
    },
    setQuery(query) {
      search.value = query;
    },
  };
}

export interface BarAction {
  label: string;
  run(): void;
  /** An icon before the label. */
  icon?: Parameters<typeof iconSvg>[0];
}

export interface Bar {
  /** Shows a message with its buttons, in place of what the bar said before. */
  show(message: string, actions?: readonly BarAction[]): void;
  hide(): void;
}

/**
 * The bar at the bottom of the page: a message that stays until acted on or replaced (no
 * storage; and the undo, import and other-tab messages).
 */
export function createBar(): Bar {
  const bar = byId("bar");
  return {
    show(message, actions = []) {
      const text = document.createElement("span");
      text.className = "notes-bar-text";
      text.textContent = message;
      const buttons = actions.map((a) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ui-btn ui-btn--small";
        if (a.icon) b.append(iconSvg(a.icon));
        b.append(a.label);
        b.addEventListener("click", () => a.run());
        return b;
      });
      bar.replaceChildren(text, ...buttons);
      bar.hidden = false;
    },
    hide() {
      bar.hidden = true;
      bar.replaceChildren();
    },
  };
}
