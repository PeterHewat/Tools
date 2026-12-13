/**
 * The task graph: what is ready, what a link or a move does to the order and what deleting a
 * task passes on. Plain functions over plain data; none of them mutates its input, and each
 * change returns a new Project.
 *
 * Decisions where the design leaves room:
 * - Done tasks keep their place in the order, and "a task is never above one it comes after"
 *   holds for them too.
 * - A move passes tasks; of those, only the ones the order forces along go with it. Blocked and
 *   done tasks that are passed otherwise stay where they are.
 * - Moving up stops below the nearest passed task that the moved one comes after (directly or in
 *   turn) and that is not done, and reports it as `stoppedBy`. Moving down never stops: the
 *   passed tasks that come after the moved one simply go down with it, even when that is the
 *   listed task it was meant to pass.
 * - A task ID that is not in the project is a programming error and throws.
 */
import { adoptTag, cleanTag, knownTags, sameTag } from "./tags.js";
import type { Project, Task } from "./types.js";

export const newId = (): string => crypto.randomUUID();

type Lookup = Map<string, Task>;

const lookup = (tasks: readonly Task[]): Lookup => new Map(tasks.map((t) => [t.id, t]));

function indexOf(project: Project, id: string): number {
  const i = project.tasks.findIndex((t) => t.id === id);
  if (i < 0) throw new Error(`No task ${id} in project ${project.id}`);
  return i;
}

const withTasks = (project: Project, tasks: Task[]): Project => ({ ...project, tasks });

const unique = (ids: readonly string[]): string[] => [...new Set(ids)];

/** Not done, and every task it comes after is done. */
function ready(task: Task, byId: Lookup): boolean {
  return (
    task.doneAt === null &&
    task.after.every((id) => {
      const before = byId.get(id);
      return !before || before.doneAt !== null;
    })
  );
}

/** Everything `id` comes after, directly or in turn. */
function ancestors(byId: Lookup, id: string) {
  const found = new Set<string>();
  const walk = (from: string) => {
    for (const a of byId.get(from)?.after ?? []) {
      const t = byId.get(a);
      if (!t || found.has(a)) continue;
      found.add(a);
      walk(a);
    }
  };
  walk(id);
  return found;
}

/** Everything that comes after `id`, directly or in turn. */
function descendants(tasks: readonly Task[], id: string): Set<string> {
  const next = new Map<string, string[]>();
  for (const t of tasks) {
    for (const a of t.after) {
      const list = next.get(a);
      if (list) list.push(t.id);
      else next.set(a, [t.id]);
    }
  }
  const found = new Set<string>();
  const walk = (from: string) => {
    for (const d of next.get(from) ?? []) {
      if (found.has(d)) continue;
      found.add(d);
      walk(d);
    }
  };
  walk(id);
  return found;
}

// ---- Ready and blocked ----

export function isReady(project: Project, taskId: string): boolean {
  return ready(project.tasks[indexOf(project, taskId)], lookup(project.tasks));
}

/** IDs of the ready tasks, in the project's order. */
export function readyIds(project: Project): string[] {
  const byId = lookup(project.tasks);
  return project.tasks.filter((t) => ready(t, byId)).map((t) => t.id);
}

/** The tasks it comes directly after that are not done, in the order of its links. */
export function blockedBy(project: Project, taskId: string): Task[] {
  const byId = lookup(project.tasks);
  return project.tasks[indexOf(project, taskId)].after
    .map((id) => byId.get(id))
    .filter((t): t is Task => t !== undefined && t.doneAt === null);
}

/**
 * What ticking `taskId` alone would make ready: the tasks not done for which it is the last task
 * not done that they come after, in the project's order. The same tasks the status line names
 * as unlocked once it is ticked.
 */
export function unlocks(project: Project, taskId: string): Task[] {
  const byId = lookup(project.tasks);
  if (byId.get(taskId)?.doneAt !== null) return [];
  return project.tasks.filter((t) => {
    if (t.doneAt !== null || !t.after.includes(taskId)) return false;
    return t.after.every((id) => id === taskId || byId.get(id)?.doneAt !== null);
  });
}

// ---- Links ----

/** Whether making `taskId` come after `afterId` would make a loop (a task after itself too). */
export function wouldLoop(project: Project, taskId: string, afterId: string): boolean {
  indexOf(project, taskId);
  indexOf(project, afterId);
  return taskId === afterId || ancestors(lookup(project.tasks), afterId).has(taskId);
}

export interface LinkOption {
  task: Task;
  /** Picking it would make a loop: it is already on the other side of this task. */
  loop: boolean;
  /** Already linked to this task on this side. */
  linked: boolean;
}

/**
 * The tasks offered to link to `taskId`, every other one in the project's order: for "needs", the
 * tasks it could come after; for "unlocks", the tasks that could come after it.
 */
export function linkOptions(
  project: Project,
  taskId: string,
  side: "needs" | "unlocks"
): LinkOption[] {
  const task = project.tasks[indexOf(project, taskId)];
  const other =
    side === "needs"
      ? descendants(project.tasks, taskId)
      : ancestors(lookup(project.tasks), taskId);
  return project.tasks
    .filter((t) => t.id !== taskId)
    .map((t) => ({
      task: t,
      loop: other.has(t.id),
      linked: side === "needs" ? task.after.includes(t.id) : t.after.includes(taskId),
    }));
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a link field offers "Add 'query'": unless a task that can be picked has that title. */
export function offersAdd(options: readonly LinkOption[], query: string): boolean {
  return (
    query.trim() !== "" &&
    !options.some((o) => !o.loop && !o.linked && sameTitle(o.task.title, query))
  );
}

/**
 * Makes `taskId` come after `afterId`. Returns null when that would make a loop, and the same
 * project when the link already exists. When `afterId` is below the task, the task moves to just
 * below it, and the tasks that come after the task and would then be above it go down with it,
 * keeping their order. Nothing else moves.
 */
export function addLink(project: Project, taskId: string, afterId: string): Project | null {
  if (wouldLoop(project, taskId, afterId)) return null;
  const ti = indexOf(project, taskId);
  const ai = indexOf(project, afterId);
  if (project.tasks[ti].after.includes(afterId)) return project;
  const tasks = project.tasks.map((t) =>
    t.id === taskId ? { ...t, after: [...t.after, afterId] } : t
  );
  if (ai < ti) return withTasks(project, tasks);
  const moving = descendants(tasks, taskId).add(taskId);
  const window = tasks.slice(ti, ai + 1);
  return withTasks(project, [
    ...tasks.slice(0, ti),
    ...window.filter((t) => !moving.has(t.id)),
    ...window.filter((t) => moving.has(t.id)),
    ...tasks.slice(ai + 1),
  ]);
}

/** Stops `taskId` coming after `afterId`. The order stays as it is. */
export function removeLink(project: Project, taskId: string, afterId: string): Project {
  if (!project.tasks[indexOf(project, taskId)].after.includes(afterId)) return project;
  return withTasks(
    project,
    project.tasks.map((t) =>
      t.id === taskId ? { ...t, after: t.after.filter((a) => a !== afterId) } : t
    )
  );
}

// ---- Adding ----

function newTask(
  project: Project,
  id: string,
  title: string,
  after: string[] = [],
  tags: readonly string[] = []
): Task {
  const trimmed = title.trim();
  if (!trimmed) throw new Error("A task needs a title");
  if (project.tasks.some((t) => t.id === id)) throw new Error(`Task ${id} already exists`);
  return { id, title: trimmed, note: "", doneAt: null, after, tags: [...tags] };
}

/** Adds a ready task at the end of the project. `tags` are the ones the filter had on. */
export function addTask(
  project: Project,
  id: string,
  title: string,
  tags: readonly string[] = []
): Project {
  return withTasks(project, [...project.tasks, newTask(project, id, title, [], tags)]);
}

/** Adds a task that comes after `afterId`, directly below it (an "after …" tag). */
export function addTaskAfter(
  project: Project,
  id: string,
  title: string,
  afterId: string,
  tags: readonly string[] = []
) {
  const i = indexOf(project, afterId);
  const tasks = [...project.tasks];
  tasks.splice(i + 1, 0, newTask(project, id, title, [afterId], tags));
  return withTasks(project, tasks);
}

/**
 * Adds a task that needs `afterId` ("Add" under Unlocks): below the last task that already needs
 * it, so steps added one after another keep the order they were typed in, or directly below it
 * when none does.
 */
export function addTaskUnlocked(
  project: Project,
  id: string,
  title: string,
  afterId: string,
  tags: readonly string[] = []
) {
  let below = project.tasks[indexOf(project, afterId)].id;
  for (const t of project.tasks) if (t.after.includes(afterId)) below = t.id;
  const tasks = [...project.tasks];
  tasks.splice(indexOf(project, below) + 1, 0, newTask(project, id, title, [afterId], tags));
  return withTasks(project, tasks);
}

/**
 * Adds a task directly above `beforeId`, which then comes after it: "Add 'Title'" in After…, a
 * step that was forgotten.
 */
export function addTaskBefore(
  project: Project,
  id: string,
  title: string,
  beforeId: string,
  tags: readonly string[] = []
) {
  const i = indexOf(project, beforeId);
  const tasks = project.tasks.map((t) =>
    t.id === beforeId ? { ...t, after: [...t.after, id] } : t
  );
  tasks.splice(i, 0, newTask(project, id, title, [], tags));
  return withTasks(project, tasks);
}

// ---- Ticking, editing and deleting ----

function update(project: Project, taskId: string, change: Partial<Task>): Project {
  indexOf(project, taskId);
  return withTasks(
    project,
    project.tasks.map((t) => (t.id === taskId ? { ...t, ...change } : t))
  );
}

/**
 * Replaces a task's tags. Each name is trimmed and matched to a tag the project already uses,
 * so a different case does not become a second tag. One already on the task is kept once. The
 * same project when the list does not change.
 */
export function setTags(project: Project, taskId: string, tags: readonly string[]): Project {
  const task = project.tasks[indexOf(project, taskId)];
  const known = knownTags(project.tasks);
  const next: string[] = [];
  for (const text of tags) {
    const tag = adoptTag(known, text);
    if (!tag || next.some((t) => sameTag(t, tag))) continue;
    next.push(tag);
  }
  if (next.length === task.tags.length && next.every((tag, i) => tag === task.tags[i]))
    return project;
  return update(project, taskId, { tags: next });
}

/**
 * Renames `from` on every task. A new name that matches another tag merges the two. A spelling
 * change of the same tag is kept. The same project when nothing changes.
 */
export function renameTag(project: Project, from: string, to: string): Project {
  const cleaned = cleanTag(to);
  const known = knownTags(project.tasks);
  if (!cleaned || !known.some((tag) => sameTag(tag, from))) return project;
  const onto = known.find((tag) => sameTag(tag, cleaned) && !sameTag(tag, from));
  const name = onto ?? cleaned;
  let changed = false;
  const tasks = project.tasks.map((task) => {
    if (!task.tags.some((tag) => sameTag(tag, from))) return task;
    const tags: string[] = [];
    for (const tag of task.tags) {
      const next = sameTag(tag, from) ? name : tag;
      if (!tags.some((t) => sameTag(t, next))) tags.push(next);
    }
    if (tags.length === task.tags.length && tags.every((tag, i) => tag === task.tags[i]))
      return task;
    changed = true;
    return { ...task, tags };
  });
  return changed ? withTasks(project, tasks) : project;
}

/** Takes `tag` off every task. The same project when none had it. */
export function deleteTag(project: Project, tag: string): Project {
  let changed = false;
  const tasks = project.tasks.map((task) => {
    if (!task.tags.some((t) => sameTag(t, tag))) return task;
    changed = true;
    return { ...task, tags: task.tags.filter((t) => !sameTag(t, tag)) };
  });
  return changed ? withTasks(project, tasks) : project;
}

/** Changes a task's title (trimmed, never empty) and note; the same project when unchanged. */
export function editTask(project: Project, taskId: string, title: string, note: string): Project {
  const task = project.tasks[indexOf(project, taskId)];
  const trimmed = title.trim();
  if (!trimmed) throw new Error("A task needs a title");
  if (task.title === trimmed && task.note === note) return project;
  return update(project, taskId, { title: trimmed, note });
}

/** Ticks a task, ready or not, at `at` (ms since the epoch). */
export const tick = (project: Project, taskId: string, at: number): Project =>
  update(project, taskId, { doneAt: at });

/** Reopens a task. That task alone changes; what follows it keeps its done state. */
export const untick = (project: Project, taskId: string): Project =>
  update(project, taskId, { doneAt: null });

/**
 * Deletes a task. One that is not done passes its links on: each task directly after it now
 * comes after everything it came after. A done task is only removed.
 */
export function deleteTask(project: Project, taskId: string): Project {
  const gone = project.tasks[indexOf(project, taskId)];
  const passOn = gone.doneAt === null ? gone.after : [];
  return withTasks(
    project,
    project.tasks
      .filter((t) => t.id !== taskId)
      .map((t) =>
        t.after.includes(taskId)
          ? { ...t, after: unique([...t.after.filter((a) => a !== taskId), ...passOn]) }
          : t
      )
  );
}

// ---- Moving ready tasks ----

export interface MoveResult {
  project: Project;
  /** Set when moving up stopped below this task, which the moved one comes after. */
  stoppedBy?: string;
}

const sameOrder = (a: readonly Task[], b: readonly Task[]) => a.every((t, i) => t.id === b[i].id);

/**
 * Moves the ready task `taskId` to position `to` among the `listed` ready tasks (the ready tasks
 * the view shows, in order; any that are not ready are ignored). It goes directly above the
 * listed task at `to` when moving up, directly below it when moving down, passing the tasks in
 * between. Of those, the tasks it comes after (directly or in turn) go up with it to just above
 * it, the tasks that come after it go down with it to just below it, and the rest stay. A task it
 * comes after that is not done cannot go up with it: the move stops just below it and names it.
 * A task that is not ready, or not listed, does not move. The project is returned as it was when
 * nothing moves.
 */
export function moveReady(
  project: Project,
  taskId: string,
  listed: readonly string[],
  to: number
): MoveResult {
  const ti = indexOf(project, taskId);
  const byId = lookup(project.tasks);
  const shown = listedReady(project, byId, listed);
  const from = shown.indexOf(taskId);
  const target = Math.max(0, Math.min(to, shown.length - 1));
  if (from < 0 || target === from) return { project };
  const tasks = project.tasks;
  const task = tasks[ti];
  const ui = indexOf(project, shown[target]);
  let result: Task[];
  let stoppedBy: string | undefined;
  if (target < from) {
    const above = ancestors(byId, taskId);
    let start = ui;
    for (let i = ti - 1; i >= ui; i--) {
      if (above.has(tasks[i].id) && tasks[i].doneAt === null) {
        start = i + 1;
        stoppedBy = tasks[i].id;
        break;
      }
    }
    const passed = tasks.slice(start, ti);
    result = [
      ...tasks.slice(0, start),
      ...passed.filter((t) => above.has(t.id)),
      task,
      ...passed.filter((t) => !above.has(t.id)),
      ...tasks.slice(ti + 1),
    ];
  } else {
    const below = descendants(tasks, taskId);
    const passed = tasks.slice(ti + 1, ui + 1);
    result = [
      ...tasks.slice(0, ti),
      ...passed.filter((t) => !below.has(t.id)),
      task,
      ...passed.filter((t) => below.has(t.id)),
      ...tasks.slice(ui + 1),
    ];
  }
  const moved = sameOrder(result, tasks) ? project : withTasks(project, result);
  return stoppedBy === undefined ? { project: moved } : { project: moved, stoppedBy };
}

/** Move up: directly above the listed ready task above it. */
export function moveUp(project: Project, taskId: string, listed: readonly string[]) {
  return moveReady(project, taskId, listed, readyPosition(project, taskId, listed) - 1);
}

/** Move down: directly below the listed ready task below it. */
export function moveDown(project: Project, taskId: string, listed: readonly string[]) {
  return moveReady(project, taskId, listed, readyPosition(project, taskId, listed) + 1);
}

/** Move to top: above the first listed ready task. */
export const moveToTop = (project: Project, taskId: string, listed: readonly string[]) =>
  moveReady(project, taskId, listed, 0);

/** Move to where `targetId`, another listed ready task, is now (a drop). */
export const moveNextTo = (
  project: Project,
  taskId: string,
  listed: readonly string[],
  targetId: string
): MoveResult => {
  const to = readyPosition(project, targetId, listed);
  return to < 0 ? { project } : moveReady(project, taskId, listed, to);
};

/** The listed tasks that are ready, in the project's order whatever order they were listed in. */
function listedReady(project: Project, byId: Lookup, listed: readonly string[]): string[] {
  const shown = new Set(listed);
  return project.tasks.filter((t) => shown.has(t.id) && ready(t, byId)).map((t) => t.id);
}

/** The task's position among the listed ready tasks (-1 when not there, which moves nothing). */
const readyPosition = (project: Project, taskId: string, listed: readonly string[]) =>
  listedReady(project, lookup(project.tasks), listed).indexOf(taskId);

// ---- Checking ----

/** No task is above one it comes after. Links to missing tasks are ignored here. */
export function isValidOrder(project: Project): boolean {
  const pos = new Map(project.tasks.map((t, i) => [t.id, i]));
  return project.tasks.every((t, i) => t.after.every((a) => (pos.get(a) ?? -1) < i));
}

/**
 * Everything wrong with a project, as sentences that name tasks by title: duplicate IDs, empty
 * titles, links to itself, to a missing task or twice to the same task, loops, and tasks above
 * one they come after. Empty when the project is sound.
 */
export function validateProject(project: Project): string[] {
  const problems: string[] = [];
  const byId: Lookup = new Map();
  const pos = new Map<string, number>();
  for (const [i, t] of project.tasks.entries()) {
    if (byId.has(t.id)) problems.push(`Two tasks have the ID ${t.id}.`);
    else {
      byId.set(t.id, t);
      pos.set(t.id, i);
    }
    if (!t.title.trim()) problems.push(`Task ${t.id} has no title.`);
  }
  const name = (id: string) => {
    const title = byId.get(id)?.title.trim();
    return title ? `“${title}”` : `task ${id}`;
  };
  project.tasks.forEach((t, i) => {
    const seen = new Set<string>();
    for (const a of t.after) {
      if (a === t.id) problems.push(`${name(t.id)} comes after itself.`);
      else if (seen.has(a)) problems.push(`${name(t.id)} comes after ${name(a)} twice.`);
      else if (!byId.has(a)) problems.push(`${name(t.id)} comes after a task that is missing.`);
      else if (pos.get(a)! > i)
        problems.push(`${name(t.id)} is above ${name(a)}, which it comes after.`);
      seen.add(a);
    }
  });
  for (const loop of loops(byId)) {
    const names = loop.sort((a, b) => pos.get(a)! - pos.get(b)!).map(name);
    problems.push(`${names.join(", ")} wait on each other in a loop.`);
  }
  return problems;
}

/**
 * Groups of two or more tasks that wait on each other (Tarjan's strongly connected components),
 * walked with an explicit stack so an imported chain of any length cannot overflow the call stack.
 */
function loops(byId: Lookup): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const found: string[][] = [];
  const open = (id: string) => {
    index.set(id, counter);
    low.set(id, counter++);
    stack.push(id);
    onStack.add(id);
  };
  for (const root of byId.keys()) {
    if (index.has(root)) continue;
    open(root);
    const walk: { id: string; next: number }[] = [{ id: root, next: 0 }];
    while (walk.length) {
      const frame = walk[walk.length - 1];
      const after = byId.get(frame.id)!.after;
      if (frame.next < after.length) {
        const a = after[frame.next++];
        if (a === frame.id || !byId.has(a)) continue;
        if (!index.has(a)) {
          open(a);
          walk.push({ id: a, next: 0 });
        } else if (onStack.has(a)) low.set(frame.id, Math.min(low.get(frame.id)!, index.get(a)!));
        continue;
      }
      walk.pop();
      const id = frame.id;
      if (walk.length) {
        const parent = walk[walk.length - 1].id;
        low.set(parent, Math.min(low.get(parent)!, low.get(id)!));
      }
      if (low.get(id) !== index.get(id)) continue;
      const group: string[] = [];
      let x: string;
      do {
        x = stack.pop()!;
        onStack.delete(x);
        group.push(x);
      } while (x !== id);
      if (group.length > 1) found.push(group);
    }
  }
  return found;
}
