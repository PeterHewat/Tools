/**
 * Where each row is shown, between one settle and the next.
 *
 * A ticked row stays where it is until the view settles (see "Ticking" in docs/apps/tasks.md). So
 * the view is drawn from a frozen layout, the rows of each section as they were at the last
 * settle, combined with the tasks' states now. A task the frozen layout does not hold (added
 * since, here or in another tab) is placed by `placeRows`. Plain functions over plain data.
 */
import { goalSet, readyIds } from "./model.js";
import type { Project, Task } from "./types.js";

export type SectionName = "ready" | "blocked" | "done";

/** The rows of a project's sections, by task ID, top to bottom. */
export interface Sections {
  ready: string[];
  blocked: string[];
  done: string[];
}

/** A project's sections at the last settle. */
export interface Frozen extends Sections {
  /** For each blocked row, the tasks it waited on then, in the order of its links. */
  waits: Record<string, string[]>;
}

export const EMPTY_FROZEN: Frozen = { ready: [], blocked: [], done: [], waits: {} };

const lookup = (project: Project) => new Map(project.tasks.map((t) => [t.id, t]));

/** Done tasks, most recently ticked first; ties keep the project's order. */
const doneOrder = (tasks: readonly Task[]): string[] =>
  tasks
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.doneAt !== null)
    .sort((a, b) => b.t.doneAt! - a.t.doneAt! || a.i - b.i)
    .map(({ t }) => t.id);

/** The section a task belongs in now. */
function sectionOf(task: Task, ready: ReadonlySet<string>): SectionName {
  if (task.doneAt !== null) return "done";
  return ready.has(task.id) ? "ready" : "blocked";
}

/**
 * The project's sections as they are now: what a settle freezes. Tasks in `leave` are left out
 * (the ones the quick-add field is still showing where they were placed).
 */
export function settle(project: Project, leave: ReadonlySet<string> = new Set()): Frozen {
  const ready = new Set(readyIds(project));
  const byId = lookup(project);
  const frozen: Frozen = { ready: [], blocked: [], done: [], waits: {} };
  for (const t of project.tasks) {
    if (leave.has(t.id)) continue;
    const section = sectionOf(t, ready);
    if (section === "done") continue;
    frozen[section].push(t.id);
    if (section === "blocked")
      frozen.waits[t.id] = t.after.filter((a) => byId.get(a)?.doneAt === null);
  }
  frozen.done = doneOrder(project.tasks).filter((id) => !leave.has(id));
  return frozen;
}

/**
 * The rows to show: the frozen layout, less the tasks gone since, plus the tasks it does not
 * hold. Those go in the section they belong in now, at their place in the project's order (in
 * Done, by when they were ticked). A task in `placed` (added in the quick-add field, which still
 * has focus) stays where it was put instead: a ready one in Ready, and a blocked one in Ready too
 * unless a task it comes after is shown in an unfolded Blocked (`blockedShown`), so a chain can be
 * watched as it is typed rather than vanishing into a folded section. With
 * `include` (the Goal view), a task the frozen layout does not hold is added only when it is in
 * `include` or `placed`.
 */
export function placeRows(
  frozen: Frozen,
  project: Project,
  placed: ReadonlySet<string> = new Set(),
  include?: ReadonlySet<string>,
  blockedShown = true
): Sections {
  const byId = lookup(project);
  const index = new Map(project.tasks.map((t, i) => [t.id, i]));
  const keep = (ids: readonly string[]) => ids.filter((id) => byId.has(id) && !placed.has(id));
  const rows: Sections = {
    ready: keep(frozen.ready),
    blocked: keep(frozen.blocked),
    done: keep(frozen.done),
  };
  const shown = new Set([...rows.ready, ...rows.blocked, ...rows.done]);
  const ready = new Set(readyIds(project));

  const insertByOrder = (list: string[], id: string) => {
    const at = index.get(id)!;
    let pos = 0;
    list.forEach((other, i) => {
      if (index.get(other)! < at) pos = i + 1;
    });
    list.splice(pos, 0, id);
  };
  const insertByTime = (list: string[], id: string) => {
    const at = byId.get(id)!.doneAt!;
    const pos = list.findIndex((other) => {
      const time = byId.get(other)!.doneAt;
      return time !== null && time < at;
    });
    list.splice(pos < 0 ? list.length : pos, 0, id);
  };

  // In the project's order, so a chain's next step finds the step before it already placed.
  for (const t of project.tasks) {
    if (shown.has(t.id) || (include && !include.has(t.id) && !placed.has(t.id))) continue;
    let section = sectionOf(t, ready);
    if (
      placed.has(t.id) &&
      section === "blocked" &&
      !(blockedShown && t.after.some((a) => rows.blocked.includes(a)))
    )
      section = "ready";
    if (section === "done") insertByTime(rows.done, t.id);
    else insertByOrder(rows[section], t.id);
    shown.add(t.id);
  }
  return rows;
}

/**
 * The tasks a row names in its "after …": for a row frozen in Blocked, what it waited on at the
 * last settle, and for one frozen in Ready, nothing (it waited on nothing then), so a row keeps
 * its height as tasks are ticked and reopened; otherwise what it waits on now.
 */
export function waitsOf(frozen: Frozen, project: Project, taskId: string): string[] {
  const byId = lookup(project);
  if (Object.hasOwn(frozen.waits, taskId)) return frozen.waits[taskId].filter((a) => byId.has(a));
  if (frozen.ready.includes(taskId)) return [];
  return byId.get(taskId)?.after.filter((a) => byId.get(a)?.doneAt === null) ?? [];
}

/**
 * The Goal view's sections as they are now: the tasks still in the goal's way (`goalSet`), ready
 * ones then blocked ones, and no Done section.
 */
export function settleGoal(
  project: Project,
  goalId: string,
  leave: ReadonlySet<string> = new Set()
): Frozen {
  const inWay = new Set(goalSet(project, goalId));
  const all = settle(project, leave);
  const keep = (ids: string[]) => ids.filter((id) => inWay.has(id));
  const blocked = keep(all.blocked);
  return {
    ready: keep(all.ready),
    blocked,
    done: [],
    waits: Object.fromEntries(blocked.map((id) => [id, all.waits[id]])),
  };
}

/**
 * The frozen layout with Ready and Blocked put in the project's order again, each row keeping its
 * section: after a move, which changes the order and nothing else.
 */
export function reorder(frozen: Frozen, project: Project): Frozen {
  const index = new Map(project.tasks.map((t, i) => [t.id, i]));
  const at = (id: string) => index.get(id) ?? project.tasks.length;
  const sort = (ids: string[]) => [...ids].sort((a, b) => at(a) - at(b));
  return { ...frozen, ready: sort(frozen.ready), blocked: sort(frozen.blocked) };
}

/**
 * A settle that leaves one row where it is shown: opening a task settles the view, but its row
 * stays in the section and place it was shown in (`shown`, the rows as last drawn) while its
 * editor is open, so the editor never opens in a folded section or out of the view. `next` is the
 * settled layout, `before` the layout the row was drawn from (for what a Blocked row names in its
 * "after …"). A task `shown` does not hold is left as `next` has it.
 */
export function keepRow(
  next: Frozen,
  before: Frozen,
  shown: Sections,
  project: Project,
  taskId: string
): Frozen {
  const section = (["ready", "blocked", "done"] as const).find((s) => shown[s].includes(taskId));
  if (!section) return next;
  const without = (ids: string[]) => ids.filter((id) => id !== taskId);
  const kept: Frozen = {
    ready: without(next.ready),
    blocked: without(next.blocked),
    done: without(next.done),
    waits: { ...next.waits },
  };
  const waits = waitsOf(before, project, taskId);
  delete kept.waits[taskId];
  // Next to the nearest row the settled section still holds, above it then below it; failing
  // both, at its place in the project's order.
  const list = kept[section];
  const at = shown[section].indexOf(taskId);
  const prev = shown[section].slice(0, at).findLast((id) => list.includes(id));
  const below = shown[section].slice(at + 1).find((id) => list.includes(id));
  let pos: number;
  if (prev !== undefined) pos = list.indexOf(prev) + 1;
  else if (below !== undefined) pos = list.indexOf(below);
  else {
    const index = new Map(project.tasks.map((t, i) => [t.id, i]));
    const mine = index.get(taskId) ?? project.tasks.length;
    pos = list.filter((id) => (index.get(id) ?? project.tasks.length) < mine).length;
  }
  list.splice(pos, 0, taskId);
  if (section === "blocked") kept.waits[taskId] = waits;
  return kept;
}

/** All projects: each project's sections at the last settle, by project ID. */
export type FrozenAll = Record<string, Frozen>;

export function settleAll(projects: readonly Project[]): FrozenAll {
  return Object.fromEntries(projects.map((p) => [p.id, settle(p)]));
}

/**
 * The rows All projects shows for one project: its ready rows at the last settle, ticked or
 * not, plus tasks ready now that it did not hold then (added in another tab).
 */
export function placeAllRows(frozen: FrozenAll, project: Project): string[] {
  return placeRows(Object.hasOwn(frozen, project.id) ? frozen[project.id] : EMPTY_FROZEN, project)
    .ready;
}

/** What changing a task's done state did to the others. */
export interface TickEffect {
  /** Ready now and not before: what a tick unlocked. */
  unlocked: Task[];
  /** Ready before and not now: what waits for a reopened task again. */
  waiting: Task[];
}

/** Compares the project before and after a change to `taskId`'s done state. */
export function tickEffect(before: Project, after: Project, taskId: string): TickEffect {
  const was = new Set(readyIds(before));
  const now = new Set(readyIds(after));
  const others = after.tasks.filter((t) => t.id !== taskId);
  return {
    unlocked: others.filter((t) => now.has(t.id) && !was.has(t.id)),
    waiting: others.filter((t) => was.has(t.id) && !now.has(t.id)),
  };
}

/** "A", "A and B", "A, B and C", then "A, B and 3 more". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/**
 * The status line after ticking or reopening `task`, empty when it changed nothing else.
 * `project` names the project too (in All projects).
 */
export function tickMessage(task: Task, effect: TickEffect, project?: string): string {
  const where = project ? ` in ${project}` : "";
  const titles = (tasks: readonly Task[]) => listNames(tasks.map((t) => t.title));
  if (task.doneAt !== null)
    return effect.unlocked.length ? `Unlocked${where}: ${titles(effect.unlocked)}` : "";
  return effect.waiting.length
    ? `Waiting again for ${task.title}${where}: ${titles(effect.waiting)}`
    : "";
}
