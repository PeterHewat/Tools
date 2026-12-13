/**
 * Reading a project from data that came from outside the running app: a stored record or an
 * imported file. Both check every field's shape first, then the graph (`validateProject`), and
 * name what is wrong rather than repair it.
 */
import { validateProject } from "./model.js";
import { cleanTag, sameTag } from "./tags.js";
import type { Project, Task } from "./types.js";

/** The name of the project the first visit opens, and that deleting the last project leaves. */
export const FIRST_PROJECT_NAME = "My tasks";

export const emptyProject = (id: string): Project => ({ id, name: FIRST_PROJECT_NAME, tasks: [] });

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Projects in name order, the order the switcher and All projects list them in. */
export const byName = (a: Project, b: Project): number =>
  collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const quoted = (text: string) => `“${text}”`;

/** How a project is named in a problem: its name when it has one, else its place. */
function projectLabel(value: unknown, place: number): string {
  const name = isObject(value) && typeof value.name === "string" ? value.name.trim() : "";
  return name ? `Project ${quoted(name)}` : `Project ${place + 1}`;
}

function readTask(value: unknown, place: number, problems: string[]): Task | null {
  const title = isObject(value) && typeof value.title === "string" ? value.title.trim() : "";
  const label = title ? `Task ${quoted(title)}` : `Task ${place + 1}`;
  if (!isObject(value)) {
    problems.push(`${label} is not a task.`);
    return null;
  }
  const before = problems.length;
  if (typeof value.id !== "string" || !value.id) problems.push(`${label} has no ID.`);
  if (typeof value.title !== "string") problems.push(`${label} has no title.`);
  if (typeof value.note !== "string") problems.push(`${label} has no note text.`);
  if (value.doneAt !== null && !(typeof value.doneAt === "number" && Number.isFinite(value.doneAt)))
    problems.push(`${label} has a done time that is not a time.`);
  if (!Array.isArray(value.after) || value.after.some((a) => typeof a !== "string"))
    problems.push(`${label} has links that are not a list of task IDs.`);
  const tags = readTags(value.tags, label, problems);
  if (problems.length > before || !tags) return null;
  return {
    id: value.id as string,
    title: value.title as string,
    note: value.note as string,
    doneAt: value.doneAt as number | null,
    after: [...(value.after as string[])],
    tags,
  };
}

/** Tags already in their stored form: a short name, each once. Null when any is not. */
function readTags(value: unknown, label: string, problems: string[]): string[] | null {
  if (!Array.isArray(value)) {
    problems.push(`${label} has no tags.`);
    return null;
  }
  const tags: string[] = [];
  for (const tag of value) {
    if (typeof tag !== "string" || cleanTag(tag) !== tag) {
      problems.push(`${label} has a tag that is not a short name.`);
      return null;
    }
    if (tags.some((t) => sameTag(t, tag))) {
      problems.push(`${label} has the tag ${quoted(tag)} twice.`);
      return null;
    }
    tags.push(tag);
  }
  return tags;
}

/**
 * The project in `value`, copied to exactly the known fields, or the problems with it, each
 * prefixed with the project's name (or its place, 0-based, when it has none).
 */
export function readProject(
  value: unknown,
  place: number
): { project: Project; problems: [] } | { project: null; problems: string[] } {
  const label = projectLabel(value, place);
  if (!isObject(value)) return { project: null, problems: [`${label} is not a project.`] };
  const problems: string[] = [];
  if (typeof value.id !== "string" || !value.id) problems.push("It has no ID.");
  if (typeof value.name !== "string" || !value.name.trim()) problems.push("It has no name.");
  let tasks: Task[] = [];
  if (!Array.isArray(value.tasks)) problems.push("It has no list of tasks.");
  else {
    const read = value.tasks.map((t, i) => readTask(t, i, problems));
    if (!problems.length) tasks = read as Task[];
  }
  if (!problems.length) {
    const project: Project = { id: value.id as string, name: value.name as string, tasks };
    problems.push(...validateProject(project));
    if (!problems.length) return { project, problems: [] };
  }
  return { project: null, problems: problems.map((p) => `${label}: ${p}`) };
}
