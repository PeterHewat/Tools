/**
 * Export and Import: every project as one JSON file carrying a format marker and version.
 *
 *   { "format": "tools-tasks", "version": 1, "exported": "<ISO time>", "projects": [Project…] }
 *
 * Import checks the whole file before adding anything and reports every problem at once. What it
 * adds gets new IDs, so importing a file twice gives two copies.
 *
 * The first visit's project is replaced by an import while the existing set is exactly one
 * project named "Tasks" with no tasks. That is the simplest rule that never loses anything:
 * whether it was renamed and named back, or emptied by hand, replacing it removes nothing that
 * was there. No extra flag is stored for it.
 */
import { FIRST_PROJECT_NAME, readProject } from "./format.js";
import type { Project } from "./types.js";

export const FILE_FORMAT = "tools-tasks";
export const FILE_VERSION = 1;

const pad = (n: number) => String(n).padStart(2, "0");
/** The local date, YYYY-MM-DD. */
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export interface ExportFile {
  text: string;
  /** e.g. tasks-2026-12-02.json, from the local date. */
  filename: string;
}

/** Every project, as the Export file. */
export function exportFile(projects: readonly Project[], now: Date): ExportFile {
  const file = {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    exported: now.toISOString(),
    projects,
  };
  return { text: `${JSON.stringify(file, null, 2)}\n`, filename: `tasks-${isoDate(now)}.json` };
}

/**
 * What the store holds, exactly as it was read, for the screen that says it cannot be read. This
 * is not an Export file and Import does not take it.
 */
export function storedDump(records: readonly unknown[], now: Date): ExportFile {
  return {
    text: `${JSON.stringify(records, null, 2)}\n`,
    filename: `tasks-stored-${isoDate(now)}.json`,
  };
}

export type ImportResult =
  | {
      ok: true;
      /** The projects to add, with new IDs and free names, in the file's order. */
      projects: Project[];
      /** The existing project the import replaces (the untouched first-visit one), or null. */
      replace: string | null;
    }
  | { ok: false; problems: string[] };

/** True for the first visit's project as long as nothing has been put in it. */
export const isUntouchedFirst = (existing: readonly Project[]): boolean =>
  existing.length === 1 &&
  existing[0].name === FIRST_PROJECT_NAME &&
  existing[0].tasks.length === 0;

/** `name`, or the first free numbered form of it: "Home (2)", then "Home (3)". */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  const base = name.replace(/ \(\d+\)$/, "");
  let n = 2;
  while (taken.has(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

/** Fresh IDs for a project and its tasks, with the links following them. */
function renumber(project: Project, newId: () => string): Project {
  const ids = new Map(project.tasks.map((t) => [t.id, newId()]));
  return {
    id: newId(),
    name: project.name,
    tasks: project.tasks.map((t) => ({
      ...t,
      id: ids.get(t.id)!,
      title: t.title.trim(),
      after: t.after.map((a) => ids.get(a)!),
    })),
  };
}

/** Reads an Export file against the projects already kept. Adds nothing itself. */
export function parseImport(
  text: string,
  existing: readonly Project[],
  newId: () => string
): ImportResult {
  const fail = (...problems: string[]): ImportResult => ({ ok: false, problems });
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return fail("The file is not JSON.");
  }
  if (typeof file !== "object" || file === null || Array.isArray(file))
    return fail("The file is not a Tasks export.");
  const f = file as Record<string, unknown>;
  if (f.format !== FILE_FORMAT) return fail("The file is not a Tasks export.");
  if (f.version !== FILE_VERSION)
    return fail(
      typeof f.version === "number" && f.version > FILE_VERSION
        ? `The file was made by a newer version of Tasks (format ${f.version}).`
        : `The file's format version (${JSON.stringify(f.version) ?? "none"}) is not one this version of Tasks reads.`
    );
  if (!Array.isArray(f.projects)) return fail("The file has no list of projects.");
  if (!f.projects.length) return fail("The file holds no projects.");

  const problems: string[] = [];
  const read: Project[] = [];
  f.projects.forEach((value, i) => {
    const r = readProject(value, i);
    if (r.project) read.push(r.project);
    else problems.push(...r.problems);
  });
  if (problems.length) return fail(...problems);

  const replace = isUntouchedFirst(existing) ? existing[0].id : null;
  const taken = new Set(existing.filter((p) => p.id !== replace).map((p) => p.name));
  const projects = read.map((p) => {
    const name = freeName(p.name.trim(), taken);
    taken.add(name);
    return { ...renumber(p, newId), name };
  });
  return { ok: true, projects, replace };
}
