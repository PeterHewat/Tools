/**
 * Draws the views: a project's To do view (To do, then Blocked and Done, which fold) and All
 * projects. Rows come from the frozen layout (`layout.ts`) and show each task's state now, so a
 * ticked row stays where it was, struck through, until the view settles.
 *
 * Every element a person can focus carries `data-focus`, so a redraw puts focus back where it was.
 * A row is the drag handle (or its empty place), the tick box, the title and the chevron that opens
 * and closes it. The open task editor is one element kept across redraws (`editor.ts`): its row
 * takes it in place of the title, and keeps everything else.
 */
import { iconSvg } from "@tools/ui";
import { byName } from "./format.js";
import {
  EMPTY_FROZEN,
  type Frozen,
  type FrozenAll,
  placeAllRows,
  type Sections,
  unlocksOf,
  waitsOf,
} from "./layout.js";
import { readyIds } from "./model.js";
import type { Unfolded } from "./prefs.js";
import { matchesTags } from "./tags.js";
import type { Project, Task } from "./types.js";

export interface ListActions {
  /** The tick box: tick the task, or reopen it. */
  toggle(projectId: string, taskId: string): void;
  /** The title, or a closed row's chevron: open the task's editor. */
  open(projectId: string, taskId: string): void;
  /** The open row's chevron: close the editor. */
  close(): void;
  /** A section's heading: fold or unfold it. */
  fold(section: keyof Unfolded, open: boolean): void;
  /** A project's name in All projects: open that project. */
  openProject(projectId: string): void;
  /** Arrow Up or Down on a ready task's drag handle: move it one place among the listed ones. */
  step(taskId: string, how: "up" | "down"): void;
}

/** The open editor: the task it edits and its element, which its row shows. */
export interface Editing {
  taskId: string;
  element: HTMLElement;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

/** Text the person wrote, read in its own direction: Arabic and Hebrew from the right. */
const written = (className: string, text: string) => {
  const e = el("span", className, text);
  e.dir = "auto";
  return e;
};

interface RowOptions {
  /** The tasks named in its "needs …", by ID. */
  waits: readonly string[];
  /** The tasks named in its "unlocks …", by ID: a To do row's, when it has no "needs …". */
  unlocks?: readonly string[];
  /** The drag handle shows (a ready task in To do). */
  handle: boolean;
  /** The open editor, when it edits this task. */
  editing?: HTMLElement | undefined;
}

function row(project: Project, task: Task, actions: ListActions, opts: RowOptions): HTMLLIElement {
  const byId = new Map(project.tasks.map((t) => [t.id, t]));
  const done = task.doneAt !== null;
  const li = el("li", "tasks-row");
  li.dataset.row = task.id;
  if (done) li.dataset.done = "";

  const tick = el("button", "tasks-tick");
  tick.type = "button";
  tick.setAttribute("role", "checkbox");
  tick.setAttribute("aria-checked", String(done));
  tick.setAttribute("aria-label", `Done: ${task.title}`);
  tick.dataset.focus = `tick:${task.id}`;
  tick.append(el("span", "tasks-box"));
  tick.addEventListener("click", () => actions.toggle(project.id, task.id));

  const title = el("button", "tasks-title");
  title.type = "button";
  title.dataset.focus = `title:${task.id}`;
  const main = el("span", "tasks-main");
  main.append(written("tasks-text", task.title));
  const note = task.note.replace(/\s+/g, " ").trim();
  if (note) main.append(written("tasks-row-note", note));
  // Tags close the title line, at its end.
  if (task.tags.length) {
    const tags = el("span", "tasks-row-tags");
    for (const tag of task.tags) tags.append(written("tasks-row-tag", tag));
    main.append(tags);
  }
  title.append(main);
  // What it waits on, or else what ticking it would unlock, takes a second line in the same row.
  const named = (ids: readonly string[] = []) =>
    ids.map((id) => byId.get(id)).filter((t): t is Task => t !== undefined);
  const waits = named(opts.waits);
  const unlocked = waits.length ? [] : named(opts.unlocks);
  if (waits.length || unlocked.length) {
    const word = waits.length ? "needs" : "unlocks";
    const line = el("span", `tasks-links tasks-${word}`);
    line.append(`${word} `);
    (waits.length ? waits : unlocked).forEach((w, i) => {
      if (i) line.append(", ");
      const name = written("tasks-links-name", w.title);
      if (w.doneAt !== null) name.dataset.done = "";
      line.append(name);
    });
    title.append(line);
    li.dataset.links = "";
  }
  title.addEventListener("click", () => actions.open(project.id, task.id));

  // The same button in the same place, open or closed: only the chevron turns (styles.css).
  const open = opts.editing !== undefined;
  if (open) li.dataset.editing = "";
  const chevron = el("button", "tasks-open");
  chevron.type = "button";
  chevron.dataset.focus = `open:${task.id}`;
  chevron.setAttribute("aria-label", `Edit ${task.title}`);
  chevron.setAttribute("aria-expanded", String(open));
  chevron.append(iconSvg("chevron-down"));
  chevron.addEventListener("click", () =>
    open ? actions.close() : actions.open(project.id, task.id)
  );

  li.append(
    opts.handle && !done ? handle(task, actions) : handleSlot(),
    tick,
    opts.editing ?? title,
    chevron
  );
  return li;
}

/**
 * The drag handle: dragged by `drag.ts`, and moved with Arrow Up and Down when it has focus. A
 * ticked row cannot be moved.
 */
function handle(task: Task, actions: ListActions): HTMLButtonElement {
  const b = el("button", "tasks-handle");
  b.type = "button";
  b.dataset.focus = `handle:${task.id}`;
  b.setAttribute("aria-label", `Move ${task.title}`);
  b.setAttribute("aria-describedby", "move-hint");
  b.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown");
  b.append(iconSvg("grip"));
  b.addEventListener("keydown", (e) => {
    const how = e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : null;
    if (!how || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    actions.step(task.id, how);
  });
  return b;
}

/** Where a handle would be, kept so every row's tick box and title line up. */
function handleSlot(): HTMLSpanElement {
  const slot = el("span", "tasks-handle");
  slot.dataset.off = "";
  return slot;
}

const editingIn = (editing: Editing | null, id: string) =>
  editing?.taskId === id ? editing.element : undefined;

function list(label: string, rows: HTMLLIElement[], drag = false): HTMLUListElement {
  const ul = el("ul", "tasks-list");
  if (drag) ul.dataset.drag = "";
  ul.setAttribute("aria-label", label);
  ul.append(...rows);
  return ul;
}

function foldable(
  name: keyof Unfolded,
  label: string,
  open: boolean,
  rows: HTMLLIElement[],
  actions: ListActions,
  drag = false
): HTMLElement {
  const section = el("section", "tasks-section");
  const heading = el("h2", "tasks-section-head");
  const button = el("button", "tasks-fold");
  button.type = "button";
  button.dataset.focus = `fold:${name}`;
  button.setAttribute("aria-expanded", String(open));
  const listId = `section-${name}`;
  button.setAttribute("aria-controls", listId);
  button.append(
    iconSvg("chevron-right", "tasks-fold-icon"),
    el("span", "tasks-fold-label", label),
    el("span", "tasks-count", String(rows.length))
  );
  button.addEventListener("click", () => actions.fold(name, !open));
  heading.append(button);
  const ul = list(label, rows, drag);
  ul.id = listId;
  ul.hidden = !open;
  section.append(heading, ul);
  return section;
}

/** A project's To do view. The section key stays `ready`. */
export function renderProject(
  root: HTMLElement,
  project: Project,
  rows: Sections,
  frozen: Frozen,
  unfolded: Unfolded,
  actions: ListActions,
  editing: Editing | null,
  /** A tag filter is on: an empty list means nothing matched, not that the project is done. */
  filtering = false
): void {
  const byId = new Map(project.tasks.map((t) => [t.id, t]));
  const ready = new Set(readyIds(project));
  const make = (ids: string[], inReady: boolean) =>
    ids.map((id) =>
      row(project, byId.get(id)!, actions, {
        waits: inReady && byId.get(id)!.doneAt === null ? waitsOf(frozen, project, id) : [],
        unlocks: inReady ? unlocksOf(frozen, project, id) : [],
        // Only a ready task moves; a row kept in Ready until the view settles may not be ready.
        handle: inReady && ready.has(id),
        editing: editingIn(editing, id),
      })
    );
  const parts: HTMLElement[] = [];
  const none = !rows.ready.length && !rows.blocked.length && !rows.done.length;
  if (!project.tasks.length) {
    parts.push(el("p", "tasks-empty", "No tasks yet. Add one below."));
  } else if (filtering && none) {
    parts.push(el("p", "tasks-empty", "Nothing matches these tags."));
  } else {
    if (rows.ready.length)
      parts.push(foldable("ready", "To do", unfolded.ready, make(rows.ready, true), actions, true));
    else if (!filtering)
      parts.push(
        el(
          "p",
          "tasks-empty",
          rows.blocked.length
            ? "Nothing is ready: every task left waits on another."
            : "Everything is done."
        )
      );
    // Blocked rows name what they wait on; a ready one placed among them does not.
    const blocked = rows.blocked.map((id) =>
      row(project, byId.get(id)!, actions, {
        waits: byId.get(id)!.doneAt === null ? waitsOf(frozen, project, id) : [],
        handle: false,
        editing: editingIn(editing, id),
      })
    );
    if (blocked.length)
      parts.push(foldable("blocked", "Blocked", unfolded.blocked, blocked, actions));
    if (rows.done.length)
      parts.push(foldable("done", "Done", unfolded.done, make(rows.done, false), actions));
  }
  root.replaceChildren(...parts);
}

/** All projects: every project's ready tasks under its name, projects in name order. */
export function renderAll(
  root: HTMLElement,
  projects: readonly Project[],
  frozen: FrozenAll,
  actions: ListActions,
  /** Chosen tags. Empty shows every ready task. */
  selected: readonly string[] = []
): void {
  const parts: HTMLElement[] = [];
  for (const project of [...projects].sort(byName)) {
    const byId = new Map(project.tasks.map((t) => [t.id, t]));
    const settled = Object.hasOwn(frozen, project.id) ? frozen[project.id] : EMPTY_FROZEN;
    const ids = placeAllRows(frozen, project).filter(
      (id) => !selected.length || matchesTags(byId.get(id)?.tags ?? [], selected)
    );
    if (!ids.length) continue;
    const group = el("section", "tasks-group");
    const heading = el("h2", "tasks-group-head");
    const open = el("button", "tasks-group-name", project.name);
    open.type = "button";
    open.dataset.focus = `project:${project.id}`;
    open.addEventListener("click", () => actions.openProject(project.id));
    heading.append(open);
    const rows = ids.map((id) =>
      row(project, byId.get(id)!, actions, {
        waits: [],
        unlocks: unlocksOf(settled, project, id),
        handle: false,
      })
    );
    group.append(heading, list(project.name, rows));
    parts.push(group);
  }
  if (!parts.length)
    parts.push(
      el(
        "p",
        "tasks-empty",
        selected.length ? "Nothing matches these tags." : "Nothing is ready in any project."
      )
    );
  root.replaceChildren(...parts);
}

/** Where focus was before a redraw: the element's `data-focus`, and in a field the caret. */
export interface FocusSpot {
  key: string;
  selection?: [number, number, "forward" | "backward" | "none"];
  scrollTop?: number;
}

const isField = (e: Element | null): e is HTMLInputElement | HTMLTextAreaElement =>
  e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement;

export function focusKey(): FocusSpot | null {
  const active = document.activeElement as HTMLElement | null;
  const key = active?.closest<HTMLElement>("[data-focus]")?.dataset.focus;
  if (key === undefined) return null;
  if (!isField(active) || active.selectionStart === null) return { key };
  return {
    key,
    selection: [
      active.selectionStart,
      active.selectionEnd ?? 0,
      active.selectionDirection ?? "none",
    ],
    scrollTop: active.scrollTop,
  };
}

const byFocusKey = (root: HTMLElement, key: string) =>
  [...root.querySelectorAll<HTMLElement>("[data-focus]")].find((e) => e.dataset.focus === key);

/**
 * Focuses the element with this `data-focus`. One in a folded section (a row that settled into
 * it) cannot take focus, so its section's fold button does.
 */
export function focusByKey(root: HTMLElement, key: string, preventScroll = false): void {
  let target = byFocusKey(root, key);
  if (target && !target.getClientRects().length)
    target =
      target.closest(".tasks-section")?.querySelector<HTMLElement>(".tasks-fold") ?? undefined;
  target?.focus({ preventScroll });
}

/** Puts focus back on the counterpart of the element that had it, and the caret where it was. */
export function restoreFocus(root: HTMLElement, spot: FocusSpot | null): void {
  if (spot === null) return;
  const target = byFocusKey(root, spot.key);
  if (!target || (document.activeElement === target && !spot.selection)) return;
  if (document.activeElement !== target) {
    focusByKey(root, spot.key, true);
    if (document.activeElement !== target) return;
  }
  if (spot.selection && isField(target)) {
    target.setSelectionRange(...spot.selection);
    target.scrollTop = spot.scrollTop ?? 0;
  }
}

/** Rows near the top of the screen, with where they are, to keep one in place across a redraw. */
export type Anchor = { id: string; top: number }[];

export function captureAnchor(root: HTMLElement, topEdge: number): Anchor {
  const rows = [...root.querySelectorAll<HTMLElement>("[data-row]")];
  const first = rows.findIndex((r) => r.getBoundingClientRect().bottom > topEdge);
  if (first < 0) return [];
  return rows
    .slice(first, first + 12)
    .map((r) => ({ id: r.dataset.row!, top: r.getBoundingClientRect().top }));
}

/** Scrolls so the first anchored row still shown is where it was. */
export function restoreAnchor(root: HTMLElement, anchor: Anchor): void {
  for (const { id, top } of anchor) {
    const rowEl = [...root.querySelectorAll<HTMLElement>("[data-row]")].find(
      (r) => r.dataset.row === id && r.getClientRects().length > 0
    );
    if (!rowEl) continue;
    const moved = rowEl.getBoundingClientRect().top - top;
    if (moved) window.scrollBy({ top: moved, behavior: "instant" });
    return;
  }
}
