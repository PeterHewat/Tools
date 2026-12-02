/**
 * Draws the views: a project's Ready view (Ready, then Blocked and Done, which fold), the Goal
 * view (the goal pinned above what stands in its way) and All projects. Rows come from the frozen layout (`layout.ts`) and show each task's state now, so a
 * ticked row stays where it was, struck through, until the view settles.
 *
 * Every element a person can focus carries `data-focus`, so a redraw puts focus back where it was.
 * The open task editor is one element kept across redraws (`editor.ts`): its row takes it in
 * place of the title and handle.
 */
import { iconSvg } from "@tools/ui";
import { byName } from "./format.js";
import { type Frozen, type FrozenAll, placeAllRows, type Sections, waitsOf } from "./layout.js";
import { readyIds } from "./model.js";
import type { Unfolded } from "./prefs.js";
import type { Project, Task } from "./types.js";

export interface ListActions {
  /** The tick box: tick the task, or reopen it. */
  toggle(projectId: string, taskId: string): void;
  /** The title: open the task's editor. */
  open(projectId: string, taskId: string): void;
  /** A section's heading: fold or unfold it. */
  fold(section: keyof Unfolded, open: boolean): void;
  /** A project's name in All projects: open that project. */
  openProject(projectId: string): void;
  /** The pinned goal's close button: back to Ready. */
  closeGoal(): void;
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

interface RowOptions {
  /** The tasks named in its "after …", by ID. */
  waits: readonly string[];
  /** The drag handle shows (a ready task in Ready). */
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
  title.append(el("span", "tasks-text", task.title));
  const waits = opts.waits.map((id) => byId.get(id)).filter((t): t is Task => t !== undefined);
  if (waits.length) {
    const after = el("span", "tasks-after");
    after.append("after ");
    waits.forEach((w, i) => {
      if (i) after.append(", ");
      const name = el("span", "tasks-after-name", w.title);
      if (w.doneAt !== null) name.dataset.done = "";
      after.append(name);
    });
    title.append(after);
  }
  title.addEventListener("click", () => actions.open(project.id, task.id));

  if (opts.editing) {
    li.dataset.editing = "";
    li.append(tick, opts.editing);
    return li;
  }

  // Dragged by `drag.ts`; a ticked row cannot be. Moving by keyboard is in the editor.
  const handle = el("span", "tasks-handle");
  handle.setAttribute("aria-hidden", "true");
  handle.append(iconSvg("grip"));
  if (!opts.handle || done) handle.dataset.off = "";

  li.append(tick, title, handle);
  return li;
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
  actions: ListActions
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
  const ul = list(label, rows);
  ul.id = listId;
  ul.hidden = !open;
  section.append(heading, ul);
  return section;
}

/** A project's Ready view. */
export function renderProject(
  root: HTMLElement,
  project: Project,
  rows: Sections,
  frozen: Frozen,
  unfolded: Unfolded,
  actions: ListActions,
  editing: Editing | null
): void {
  const byId = new Map(project.tasks.map((t) => [t.id, t]));
  const ready = new Set(readyIds(project));
  const make = (ids: string[], inReady: boolean) =>
    ids.map((id) =>
      row(project, byId.get(id)!, actions, {
        waits: inReady && byId.get(id)!.doneAt === null ? waitsOf(frozen, project, id) : [],
        // Only a ready task moves; a chain step placed in Ready while it is typed does not.
        handle: inReady && ready.has(id),
        editing: editingIn(editing, id),
      })
    );
  const parts: HTMLElement[] = [];
  if (!project.tasks.length) {
    parts.push(el("p", "tasks-empty", "No tasks yet. Add one below."));
  } else {
    if (rows.ready.length) parts.push(list("Ready", make(rows.ready, true), true));
    else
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
    const blocked = blockedRows(project, rows.blocked, frozen, actions, editing);
    if (blocked.length)
      parts.push(foldable("blocked", "Blocked", unfolded.blocked, blocked, actions));
    if (rows.done.length)
      parts.push(foldable("done", "Done", unfolded.done, make(rows.done, false), actions));
  }
  root.replaceChildren(...parts);
}

/** Blocked rows name what they wait on; a ready one placed among them does not. */
function blockedRows(
  project: Project,
  ids: readonly string[],
  frozen: Frozen,
  actions: ListActions,
  editing: Editing | null
): HTMLLIElement[] {
  const byId = new Map(project.tasks.map((t) => [t.id, t]));
  return ids.map((id) =>
    row(project, byId.get(id)!, actions, {
      waits: byId.get(id)!.doneAt === null ? waitsOf(frozen, project, id) : [],
      handle: false,
      editing: editingIn(editing, id),
    })
  );
}

/**
 * The Goal view: the goal pinned at the top, with a button that closes the view, then what
 * stands in its way, ready tasks first, then Blocked, which never folds. Nothing below a goal
 * that is done.
 */
export function renderGoal(
  root: HTMLElement,
  project: Project,
  goal: Task,
  rows: Sections,
  frozen: Frozen,
  actions: ListActions,
  editing: Editing | null
): void {
  const byId = new Map(project.tasks.map((t) => [t.id, t]));
  const ready = new Set(readyIds(project));
  const done = goal.doneAt !== null;

  const pinned = row(project, goal, actions, {
    waits: [],
    handle: false,
    editing: editingIn(editing, goal.id),
  });
  pinned.classList.add("tasks-goal-row");
  if (!pinned.hasAttribute("data-editing")) {
    pinned.querySelector(".tasks-handle")?.remove();
    const close = el("button", "tasks-goal-close");
    close.type = "button";
    close.dataset.focus = "goal-close";
    close.setAttribute("aria-label", "Close goal");
    close.append(iconSvg("close"));
    close.addEventListener("click", () => actions.closeGoal());
    pinned.append(close);
  }
  const head = el("section", "tasks-goal");
  head.setAttribute("aria-label", "Goal");
  head.append(el("h2", "tasks-goal-label", "Goal"), list("Goal", [pinned]));
  const parts: HTMLElement[] = [head];

  if (done) parts.push(el("p", "tasks-empty", "This goal is done."));
  else {
    if (rows.ready.length) {
      const readyRows = rows.ready.map((id) =>
        row(project, byId.get(id)!, actions, {
          waits: byId.get(id)!.doneAt === null ? waitsOf(frozen, project, id) : [],
          handle: ready.has(id),
          editing: editingIn(editing, id),
        })
      );
      parts.push(list("Ready", readyRows, true));
    } else
      parts.push(
        el(
          "p",
          "tasks-empty",
          rows.blocked.length
            ? "Nothing is ready: every task left waits on another."
            : "Nothing stands in its way."
        )
      );
    const blocked = blockedRows(project, rows.blocked, frozen, actions, editing);
    if (blocked.length) {
      const section = el("section", "tasks-section");
      const heading = el("h2", "tasks-section-head tasks-static-head");
      heading.append(
        el("span", "tasks-fold-label", "Blocked"),
        el("span", "tasks-count", String(blocked.length))
      );
      section.append(heading, list("Blocked", blocked));
      parts.push(section);
    }
  }
  root.replaceChildren(...parts);
}

/** All projects: every project's ready tasks under its name, projects in name order. */
export function renderAll(
  root: HTMLElement,
  projects: readonly Project[],
  frozen: FrozenAll,
  actions: ListActions
): void {
  const parts: HTMLElement[] = [];
  for (const project of [...projects].sort(byName)) {
    const ids = placeAllRows(frozen, project);
    if (!ids.length) continue;
    const byId = new Map(project.tasks.map((t) => [t.id, t]));
    const group = el("section", "tasks-group");
    const heading = el("h2", "tasks-group-head");
    const open = el("button", "tasks-group-name", project.name);
    open.type = "button";
    open.dataset.focus = `project:${project.id}`;
    open.addEventListener("click", () => actions.openProject(project.id));
    heading.append(open);
    const rows = ids.map((id) =>
      row(project, byId.get(id)!, actions, { waits: [], handle: false })
    );
    group.append(heading, list(project.name, rows));
    parts.push(group);
  }
  if (!parts.length) parts.push(el("p", "tasks-empty", "Nothing is ready in any project."));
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
