/**
 * Draws the views: a project's Ready view (Ready, then Blocked and Done, which fold) and All
 * projects. Rows come from the frozen layout (`layout.ts`) and show each task's state now, so a
 * ticked row stays where it was, struck through, until the view settles.
 *
 * Every element a person can focus carries `data-focus`, so a redraw puts focus back where it was.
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

  // Phase 4 makes the handle drag. Until then it only shows where it will be.
  const handle = el("span", "tasks-handle");
  handle.setAttribute("aria-hidden", "true");
  handle.append(iconSvg("grip"));
  if (!opts.handle || done) handle.dataset.off = "";

  li.append(tick, title, handle);
  return li;
}

function list(label: string, rows: HTMLLIElement[]): HTMLUListElement {
  const ul = el("ul", "tasks-list");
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
  actions: ListActions
): void {
  const byId = new Map(project.tasks.map((t) => [t.id, t]));
  const ready = new Set(readyIds(project));
  const make = (ids: string[], inReady: boolean) =>
    ids.map((id) =>
      row(project, byId.get(id)!, actions, {
        waits: inReady && byId.get(id)!.doneAt === null ? waitsOf(frozen, project, id) : [],
        // Only a ready task moves; a chain step placed in Ready while it is typed does not.
        handle: inReady && ready.has(id),
      })
    );
  const parts: HTMLElement[] = [];
  if (!project.tasks.length) {
    parts.push(el("p", "tasks-empty", "No tasks yet. Add one below."));
  } else {
    if (rows.ready.length) parts.push(list("Ready", make(rows.ready, true)));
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
    const blocked = rows.blocked.map((id) =>
      row(project, byId.get(id)!, actions, {
        waits: byId.get(id)!.doneAt === null ? waitsOf(frozen, project, id) : [],
        handle: false,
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

/** The focused element's `data-focus`, to find its counterpart after a redraw. */
export const focusKey = (): string | null =>
  (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-focus]")?.dataset
    .focus ?? null;

export function restoreFocus(root: HTMLElement, key: string | null): void {
  if (key === null) return;
  const target = [...root.querySelectorAll<HTMLElement>("[data-focus]")].find(
    (e) => e.dataset.focus === key
  );
  target?.focus({ preventScroll: true });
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
