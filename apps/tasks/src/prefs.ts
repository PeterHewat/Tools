/**
 * What Tasks remembers outside the project store.
 *
 * - Preferences (localStorage `tools.tasks.prefs`, the whole app): the project a new tab opens on
 *   and which of To do, Blocked and Done are unfolded in each project's view. Read field by field,
 *   anything missing or unknown given its default.
 * - The tab's view (its draft, sessionStorage via `readDraft`): the open project or All projects,
 *   and the tags chosen in the filter, so a reload shows the same thing. `resolveView` turns the
 *   view into one that fits the projects as they are now. A missing tag list is none chosen.
 * - In the same draft, a task's title and notes typed but not saved yet (`Unsaved`), written as
 *   the page goes and saved when the tab opens again.
 */
import { readDraft, readStored, writeDraft, writeStored } from "@tools/ui";
import { byName } from "./format.js";
import { cleanTag, sameTag } from "./tags.js";
import type { Project } from "./types.js";

const PREFS_KEY = "tools.tasks.prefs";
const SLUG = "tasks";
const DRAFT_VERSION = 1;

/** Which sections of a project view are unfolded. To do (`ready`) starts open; the others start folded. */
export interface Unfolded {
  ready: boolean;
  blocked: boolean;
  done: boolean;
}

export interface Prefs {
  /** The project last opened, in whichever tab, which a new tab opens on. */
  lastProject: string | null;
  /** By project ID; a project with no entry has To do open and the others folded. */
  unfolded: Record<string, Unfolded>;
}

export const FOLDED: Unfolded = { ready: true, blocked: false, done: false };

/** True when every section is at its starting position, so nothing needs storing. */
const atDefault = (unfolded: Unfolded): boolean =>
  unfolded.ready && !unfolded.blocked && !unfolded.done;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads stored preferences into `Prefs`, field by field. */
export function decodePrefs(raw: unknown): Prefs {
  const stored = isObject(raw) ? raw : {};
  const unfolded: [string, Unfolded][] = [];
  if (isObject(stored.unfolded))
    for (const [id, value] of Object.entries(stored.unfolded)) {
      if (!isObject(value)) continue;
      const entry = {
        ready: value.ready !== false,
        blocked: value.blocked === true,
        done: value.done === true,
      };
      if (!atDefault(entry)) unfolded.push([id, entry]);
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

/** The prefs with one project's sections set; an entry still at the start is left out. */
export function withUnfolded(prefs: Prefs, projectId: string, unfolded: Unfolded): Prefs {
  const { [projectId]: _, ...rest } = prefs.unfolded;
  return {
    ...prefs,
    unfolded: atDefault(unfolded) ? rest : { ...rest, [projectId]: unfolded },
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

export type View = { kind: "ready"; projectId: string } | { kind: "all" };

/** A stored view, or null when there is none or it is not a view. */
export function decodeView(raw: unknown): View | null {
  if (!isObject(raw)) return null;
  if (raw.kind === "all") return { kind: "all" };
  const { projectId } = raw;
  if (raw.kind === "ready" && typeof projectId === "string" && projectId)
    return { kind: "ready", projectId };
  return null;
}

/** Chosen tags from a draft: short names, each once. Anything else is left out. */
export function decodeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const tags: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const tag = cleanTag(item);
    if (!tag || tags.some((t) => sameTag(t, tag))) continue;
    tags.push(tag);
  }
  return tags;
}

/** A task's title and note as typed, not saved yet. */
export interface Unsaved {
  projectId: string;
  taskId: string;
  title: string;
  note: string;
  /** What was stored when they were typed: a field changed elsewhere since is left as it is. */
  base: { title: string; note: string };
}

export function decodeUnsaved(raw: unknown): Unsaved[] {
  if (!Array.isArray(raw)) return [];
  const text = (o: Record<string, unknown>, ...keys: string[]) =>
    keys.every((key) => typeof o[key] === "string");
  return raw.flatMap((item) =>
    isObject(item) &&
    text(item, "projectId", "taskId", "title", "note") &&
    isObject(item.base) &&
    text(item.base, "title", "note")
      ? [item as unknown as Unsaved]
      : []
  );
}

/**
 * This tab's view, or null when it has none, the tags its filter had chosen and what was typed
 * and not saved. A draft this version cannot read also gives null, with `error` saying so.
 */
export function readView(): {
  view: View | null;
  tags: string[];
  unsaved: Unsaved[];
  error?: string;
} {
  const draft = readDraft(SLUG, DRAFT_VERSION);
  const view = decodeView(draft.value.view);
  const tags = decodeTags(draft.value.tags);
  const unsaved = decodeUnsaved(draft.value.unsaved);
  return draft.error ? { view, tags, unsaved, error: draft.error } : { view, tags, unsaved };
}

export function writeView(
  view: View,
  tags: readonly string[],
  unsaved: readonly Unsaved[] = []
): void {
  writeDraft(SLUG, DRAFT_VERSION, { view, tags, ...(unsaved.length ? { unsaved } : {}) });
}

/**
 * The view to show, given the stored one and the projects (never empty). An unknown project
 * falls back to the last opened, then the first by name. All projects needs two or more; with
 * one, it is that one's To do.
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
  return { kind: "ready", projectId: project.id };
}
