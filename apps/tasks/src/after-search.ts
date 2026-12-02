/**
 * After… in the task editor: a search of the project's tasks that picks the one this task comes
 * after, or adds a forgotten step ("Add 'Paint'"). A combobox over a listbox: arrow keys move
 * through the tasks that can be picked, Enter picks, Escape closes the search. A task that would
 * make a loop is listed with "comes after this" and cannot be picked.
 */
import { composing } from "./keyboard.js";
import { type AfterOption, offersAdd } from "./model.js";

export interface AfterSearchHooks {
  /** The tasks offered, in the project's order (`afterOptions`). */
  options(): AfterOption[];
  pick(afterId: string): void;
  /** "Add 'title'": a new task directly above, which this task then comes after. */
  add(title: string): void;
  /** The search closed (Escape, or after a pick); focus goes back to the After… button. */
  closed(): void;
}

export interface AfterSearch {
  element: HTMLElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Lists the tasks again (the project changed), keeping the query and the active option. */
  refresh(): void;
}

interface Shown {
  /** A task's ID, or "add" for "Add '…'". */
  key: string;
  label: string;
  note: string;
  disabled: boolean;
}

const ADD = "\u0000add";
let counter = 0;

export function createAfterSearch(hooks: AfterSearchHooks): AfterSearch {
  const prefix = `after-${++counter}`;
  const element = document.createElement("div");
  element.className = "tasks-search";
  element.hidden = true;

  const input = document.createElement("input");
  input.className = "ui-input tasks-search-input";
  input.type = "text";
  input.placeholder = "Search tasks, or name a new one";
  input.autocomplete = "off";
  input.enterKeyHint = "go";
  input.dataset.focus = "after-search";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-label", "Comes after");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-controls", `${prefix}-list`);

  const listbox = document.createElement("ul");
  listbox.className = "tasks-search-list";
  listbox.id = `${prefix}-list`;
  listbox.setAttribute("role", "listbox");
  listbox.setAttribute("aria-label", "Tasks");
  // Outside the listbox, which may hold only options.
  const none = document.createElement("p");
  none.className = "tasks-search-none";
  none.textContent = "No other tasks";
  element.append(input, listbox, none);

  let shown: Shown[] = [];
  let active: string | null = null;

  const optionId = (i: number) => `${prefix}-opt-${i}`;

  function compute(): Shown[] {
    const options = hooks.options();
    const query = input.value.trim();
    const q = query.toLowerCase();
    const list: Shown[] = options
      .filter((o) => !q || o.task.title.toLowerCase().includes(q))
      .map((o) => ({
        key: o.task.id,
        label: o.task.title,
        note: o.loop
          ? "comes after this"
          : o.linked
            ? "already after"
            : o.task.doneAt
              ? "done"
              : "",
        disabled: o.loop || o.linked,
      }));
    if (offersAdd(options, query))
      list.push({ key: ADD, label: `Add “${query}”`, note: "", disabled: false });
    return list;
  }

  /** `reveal` scrolls the active option into view: only when the arrow keys moved it. */
  function draw(reveal = false) {
    shown = compute();
    const enabled = shown.filter((s) => !s.disabled);
    if (!enabled.some((s) => s.key === active)) active = enabled[0]?.key ?? null;
    listbox.replaceChildren(
      ...shown.map((s, i) => {
        const li = document.createElement("li");
        li.className = "tasks-search-option";
        li.id = optionId(i);
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(s.key === active));
        if (s.disabled) li.setAttribute("aria-disabled", "true");
        if (s.key === ADD) li.dataset.add = "";
        const label = document.createElement("span");
        label.className = "tasks-search-label";
        label.textContent = s.label;
        li.append(label);
        if (s.note) {
          const note = document.createElement("span");
          note.className = "tasks-search-note";
          note.textContent = s.note;
          li.append(note);
        }
        // Keeps focus (and the phone's keyboard) in the field.
        li.addEventListener("pointerdown", (e) => e.preventDefault());
        li.addEventListener("click", () => {
          if (!s.disabled) choose(s.key);
        });
        return li;
      })
    );
    listbox.hidden = !shown.length;
    none.hidden = shown.length > 0;
    const index = shown.findIndex((s) => s.key === active);
    if (index >= 0) {
      input.setAttribute("aria-activedescendant", optionId(index));
      if (reveal) listbox.children[index]?.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  function choose(key: string) {
    const query = input.value.trim();
    close();
    if (key === ADD) hooks.add(query);
    else hooks.pick(key);
    hooks.closed();
  }

  function step(by: number) {
    const enabled = shown.filter((s) => !s.disabled);
    if (!enabled.length) return;
    const at = enabled.findIndex((s) => s.key === active);
    const next = at < 0 ? (by > 0 ? 0 : enabled.length - 1) : at + by;
    active = enabled[Math.max(0, Math.min(enabled.length - 1, next))].key;
    draw(true);
  }

  input.addEventListener("input", () => {
    active = null;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (composing(e)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      step(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active !== null) choose(active);
    } else if (e.key === "Escape") {
      // The search closes, not the editor around it.
      e.preventDefault();
      e.stopPropagation();
      close();
      hooks.closed();
    }
  });

  function close() {
    element.hidden = true;
    input.value = "";
    active = null;
    listbox.replaceChildren();
    input.removeAttribute("aria-activedescendant");
  }

  return {
    element,
    open() {
      element.hidden = false;
      draw();
      input.focus();
    },
    close,
    isOpen: () => !element.hidden,
    refresh() {
      if (!element.hidden) draw();
    },
  };
}
