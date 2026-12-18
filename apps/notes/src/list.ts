/**
 * The note list: the search field, the Notes menu (Import, Export all), one row per note, the
 * empty state and the footer; and the bar at the bottom of the page. It draws what the app gives
 * it and reports what the person picks.
 */
import { bindMenu, bindOneLine, byId, debounce, iconSvg } from "@tools/ui";
import { exportLine, rowLine } from "./lib/page.js";
import { displayTitle, listTime, type Range } from "./lib/search.js";
import { type BarKind, topBar } from "./lib/sync.js";
import type { NoteRecord } from "./lib/types.js";

/** How long typing in the search field pauses before the list narrows. */
const SEARCH_DELAY = 150;

export interface ListOptions {
  onOpen(id: string): void;
  /** The search changed, once typing paused. */
  onSearch(query: string): void;
  /** Escape in an empty search field: back to the note, or the drawer closes. */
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
  /** The open note has something typed but was never stored: Export all can still take it. */
  unstored: boolean;
  lastExport: string | null;
  /** False when the browser keeps nothing: New note, Import and Export all are off. */
  storage: boolean;
}

export interface NoteList {
  render(state: ListState): void;
  /** The open note's row title follows the title field as it is typed. */
  showTitle(id: string, note: { title: string; text: string }): void;
  focusSearch(): void;
  /** Focus on the open note's row, or the first, or the search field when there are none. */
  focusRow(): void;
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

  /**
   * Rows are kept by note ID and filled again only when their note, the search or the day changed,
   * so a save does not redraw the list, and a row pressed while a save lands still gets its click.
   */
  interface Row {
    li: HTMLLIElement;
    button: HTMLButtonElement;
    title: HTMLElement;
    time: HTMLElement;
    pin: SVGSVGElement;
    snippet: HTMLElement;
    /** What it was last filled from. */
    note: NoteRecord | null;
    words: string;
    day: string;
  }
  const kept = new Map<string, Row>();

  function makeRow(id: string): Row {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "notes-row";
    button.dataset.id = id;
    const span = (name: string) => {
      const el = document.createElement("span");
      el.className = name;
      return el;
    };
    const title = span("notes-row-title");
    title.dir = "auto";
    const time = span("notes-row-time");
    const snippet = span("notes-row-snippet");
    snippet.dir = "auto";
    // Part of the row's name: "Shopping, Pinned, 14:05, …".
    const pin = iconSvg("pin", "notes-row-pin");
    pin.removeAttribute("aria-hidden");
    pin.setAttribute("role", "img");
    pin.setAttribute("aria-label", "Pinned");
    button.append(title, time, snippet);
    const li = document.createElement("li");
    li.append(button);
    return { li, button, title, time, pin, snippet, note: null, words: "", day: "" };
  }

  function fill(r: Row, note: NoteRecord, words: readonly string[], now: Date) {
    fillTitle(r.title, note);
    const time = listTime(note.updated, now);
    if (note.pinned) r.time.replaceChildren(r.pin, time);
    else r.time.textContent = time;
    const line = rowLine(note, words);
    r.snippet.replaceChildren(...marked(line.text, line.marks));
  }

  return {
    render(state) {
      const focused = document.activeElement;
      const now = new Date();
      const day = now.toDateString();
      const words = state.words.join("\u0000");
      const order: HTMLLIElement[] = [];
      const shown = new Set<string>();
      for (const note of state.notes) {
        let r = kept.get(note.id);
        if (!r) {
          r = makeRow(note.id);
          kept.set(note.id, r);
        }
        if (r.note !== note || r.words !== words || r.day !== day) {
          fill(r, note, state.words, now);
          r.note = note;
          r.words = words;
          r.day = day;
        }
        if (note.id === state.openId) r.button.setAttribute("aria-current", "true");
        else r.button.removeAttribute("aria-current");
        shown.add(note.id);
        order.push(r.li);
      }
      for (const [id, r] of kept)
        if (!shown.has(id)) {
          r.li.remove();
          kept.delete(id);
        }
      // Only rows out of place move.
      let at = list.firstElementChild;
      for (const li of order) {
        if (li === at) at = at.nextElementSibling;
        else list.insertBefore(li, at);
      }
      // A moved row loses focus; it gets it back.
      if (
        focused instanceof HTMLElement &&
        list.contains(focused) &&
        document.activeElement !== focused
      )
        focused.focus();

      const searching = state.words.length > 0;
      empty.hidden = state.notes.length > 0;
      list.hidden = state.notes.length === 0;
      emptyText.textContent =
        state.total === 0 ? "No notes yet." : searching ? "No note matches the search." : "";
      emptyActions.hidden = state.total > 0;
      emptyNew.disabled = !state.storage;
      emptyImport.disabled = !state.storage;
      importItem.disabled = !state.storage;
      exportItem.disabled = !state.storage || (state.total === 0 && !state.unstored);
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
    focusRow() {
      const row =
        list.querySelector<HTMLElement>('.notes-row[aria-current="true"]') ??
        list.querySelector<HTMLElement>(".notes-row");
      if (row) row.focus();
      else search.focus();
    },
    setQuery(query) {
      search.value = query;
    },
  };
}

export interface BarAction {
  label: string;
  /** What the button does; a promise when it finishes later, so focus is settled after it. */
  run(): unknown;
  /** An icon before the label. */
  icon?: Parameters<typeof iconSvg>[0];
}

export interface Bars {
  /** Puts a message with its buttons in its slot, in place of what that slot said before. */
  set(kind: BarKind, message: string, actions?: readonly BarAction[]): void;
  clear(kind: BarKind): void;
  has(kind: BarKind): boolean;
  /** Moves focus to the bar's first button, so a choice it waits for is not missed. */
  focus(): void;
}

/**
 * The bar at the bottom of the page: one message at a time, each staying until acted on or
 * replaced. Several can wait; the most pressing shows (`topBar`): another tab's change, the
 * open note deleted elsewhere, the last Undo or import summary, then the no-storage message.
 *
 * A button pressed from the keyboard often goes with its message. Once its action is done, focus
 * left on nothing goes to the next message's first button, or to `refocus` (the note, or the
 * list) when the bar is empty or has no button, rather than back to the top of the page.
 */
export function createBars(refocus: () => void): Bars {
  const bar = byId("bar");
  const waiting: Partial<Record<BarKind, { message: string; actions: readonly BarAction[] }>> = {};
  let showing: { message: string; actions: readonly BarAction[] } | undefined;

  function draw() {
    const kind = topBar(waiting);
    const next = kind ? waiting[kind] : undefined;
    if (next === showing) return;
    showing = next;
    if (!next) {
      bar.hidden = true;
      bar.replaceChildren();
      return;
    }
    const text = document.createElement("span");
    text.className = "notes-bar-text";
    text.textContent = next.message;
    const buttons = next.actions.map((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ui-btn ui-btn--small";
      if (a.icon) b.append(iconSvg(a.icon));
      b.append(a.label);
      b.addEventListener("click", () => void press(a));
      return b;
    });
    bar.replaceChildren(text, ...buttons);
    bar.hidden = false;
  }

  const firstButton = () => (bar.hidden ? null : bar.querySelector<HTMLButtonElement>("button"));

  async function press(action: BarAction) {
    const held = bar.contains(document.activeElement);
    try {
      await action.run();
    } finally {
      // Lost with its button, and not moved on by the action or the person meanwhile.
      const now = document.activeElement;
      if (held && (now === null || now === document.body)) {
        const next = firstButton();
        if (next) next.focus();
        else refocus();
      }
    }
  }

  return {
    set(kind, message, actions = []) {
      waiting[kind] = { message, actions };
      draw();
    },
    clear(kind) {
      delete waiting[kind];
      draw();
    },
    has: (kind) => waiting[kind] !== undefined,
    focus() {
      firstButton()?.focus();
    },
  };
}
