/**
 * What Tasks remembers outside the project store.
 *
 * - Preferences (localStorage `tools.tasks.prefs`, the whole app): the project a new tab opens on
 *   and which of Blocked and Done are unfolded in each project's Ready view. Read field by field,
 *   anything missing or unknown given its default.
 * - The tab's view (its draft, sessionStorage via `readDraft`): the open project, the view and
 *   the goal, so a reload shows the same thing. `resolveView` turns it into one that fits the
 *   projects as they are now.
 */
import { readDraft, readStored, writeDraft, writeStored } from "@tools/ui";
import { byName } from "./format.js";
import type { Project } from "./types.js";

const PREFS_KEY = "tools.tasks.prefs";
const SLUG = "tasks";
const DRAFT_VERSION = 1;

/** Which sections of a project's Ready view are unfolded. */
export interface Unfolded {
  blocked: boolean;
  done: boolean;
}

export interface Prefs {
  /** The project last opened, which a new tab opens on. */
  lastProject: string | null;
  /** By project ID; a project with no entry has both folded. */
  unfolded: Record<string, Unfolded>;
}

export const FOLDED: Unfolded = { blocked: false, done: false };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads stored preferences into `Prefs`, field by field. */
export function decodePrefs(raw: unknown): Prefs {
  const stored = isObject(raw) ? raw : {};
  const unfolded: [string, Unfolded][] = [];
  if (isObject(stored.unfolded))
    for (const [id, value] of Object.entries(stored.unfolded)) {
      if (!isObject(value)) continue;
      const entry = { blocked: value.blocked === true, done: value.done === true };
      if (entry.blocked || entry.done) unfolded.push([id, entry]);
    }
  return {
    lastProject: typeof stored.lastProject === "string" ? stored.lastProject : null,
    // Own keys only, so an ID such as "__proto__" stays an entry rather than a prototype.
    unfolded: Object.fromEntries(unfolded),
  };
}

export const readPrefs = (): Prefs => decodePrefs(readStored(PREFS_KEY));

export function writePrefs(prefs: Prefs): void {
  writeStored(PREFS_KEY, prefs);
}

export const unfoldedIn = (prefs: Prefs, projectId: string): Unfolded =>
  (Object.hasOwn(prefs.unfolded, projectId) && prefs.unfolded[projectId]) || FOLDED;

/** The prefs with one project's sections set; an entry with both folded is left out. */
export function withUnfolded(prefs: Prefs, projectId: string, unfolded: Unfolded): Prefs {
  const { [projectId]: _, ...rest } = prefs.unfolded;
  return {
    ...prefs,
    unfolded: unfolded.blocked || unfolded.done ? { ...rest, [projectId]: unfolded } : rest,
  };
}

/** The prefs without entries for projects that no longer exist; the same object when none. */
export function prunePrefs(prefs: Prefs, projects: readonly Project[]): Prefs {
  const ids = new Set(projects.map((p) => p.id));
  const keep = Object.entries(prefs.unfolded).filter(([id]) => ids.has(id));
  const lastGone = prefs.lastProject !== null && !ids.has(prefs.lastProject);
  if (keep.length === Object.keys(prefs.unfolded).length && !lastGone) return prefs;
  return {
    lastProject: lastGone ? null : prefs.lastProject,
    unfolded: Object.fromEntries(keep),
  };
}

// ---- The tab's view ----

export type View =
  | { kind: "ready"; projectId: string }
  | { kind: "goal"; projectId: string; goalId: string }
  | { kind: "all" };

/** A stored view, or null when there is none or it is not a view. */
export function decodeView(raw: unknown): View | null {
  if (!isObject(raw)) return null;
  const id = (key: string) => (typeof raw[key] === "string" && raw[key] ? raw[key] : null);
  const projectId = id("projectId");
  if (raw.kind === "all") return { kind: "all" };
  if (raw.kind === "ready" && projectId) return { kind: "ready", projectId };
  const goalId = id("goalId");
  if (raw.kind === "goal" && projectId && goalId) return { kind: "goal", projectId, goalId };
  return null;
}

/**
 * This tab's view, or null when it has none. A draft this version cannot read (the app is not
 * released, so it fails closed) also gives null, with `error` saying so.
 */
export function readView(): { view: View | null; error?: string } {
  const draft = readDraft(SLUG, DRAFT_VERSION);
  const view = decodeView(draft.value.view);
  return draft.error ? { view, error: draft.error } : { view };
}

export function writeView(view: View): void {
  writeDraft(SLUG, DRAFT_VERSION, { view });
}

/**
 * The view to show, given the stored one and the projects (never empty). An unknown project
 * falls back to the last opened, then the first by name. A goal that is not in the open project
 * gives that project's Ready. All projects needs two or more; with one, it is that one's Ready.
 */
export function resolveView(
  stored: View | null,
  projects: readonly Project[],
  lastProject: string | null
): View {
  if (!projects.length) throw new Error("There is always at least one project");
  const find = (id: string | null) => (id === null ? undefined : projects.find((p) => p.id === id));
  const fallback = () => find(lastProject) ?? [...projects].sort(byName)[0];
  if (stored?.kind === "all")
    return projects.length >= 2 ? stored : { kind: "ready", projectId: projects[0].id };
  const project = (stored && find(stored.projectId)) ?? fallback();
  if (
    stored?.kind === "goal" &&
    stored.projectId === project.id &&
    project.tasks.some((t) => t.id === stored.goalId)
  )
    return stored;
  return { kind: "ready", projectId: project.id };
}
