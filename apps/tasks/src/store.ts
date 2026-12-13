/**
 * Where projects are kept: IndexedDB database "tools-tasks", object store "projects", one record
 * per project, keyed by the project's ID.
 *
 * A record is `{ v: STORED_VERSION, project }` (key path `project.id`): the whole project, with
 * the stored format's version beside it rather than inside the Project type. The app is released:
 * a change to a record's shape bumps `STORED_VERSION` and `decodeRecords` reads the previous
 * version too (and `FILE_VERSION` in `parseImport`, so exported files keep opening); a record from
 * a newer version is refused. A record with an unreadable version, or one that does not read as a
 * sound project, makes `loadProjects` fail closed. That failure carries the records as they are,
 * for "download what is stored", and `clearProjects` empties the store after it.
 *
 * Every write resolves only once its transaction has completed (and rejects when it fails), so
 * the screen shows a change only once it is saved. After each one the app's other tabs are told
 * on BroadcastChannel "tools-tasks"; `onStoreChange` listens.
 *
 * The decisions are pure functions (`decodeRecords`, `encodeRecord`); the IndexedDB calls around
 * them are kept thin, in `openStore` from `@tools/ui`.
 */
import { openStore } from "@tools/ui";
import { byName, emptyProject, readProject } from "./format.js";
import { isUntouchedFirst } from "./transfer.js";
import type { Project } from "./types.js";

const DB_NAME = "tools-tasks";
/** The database's own version, for its stores; the records carry `STORED_VERSION`. */
const DB_VERSION = 1;
const STORE = "projects";
const CHANNEL = "tools-tasks";

/** The version of a stored record's format. */
export const STORED_VERSION = 1;

export interface StoredRecord {
  v: number;
  project: Project;
}

export const encodeRecord = (project: Project): StoredRecord => ({ v: STORED_VERSION, project });

/** What was stored cannot be read by this version of the app. */
export interface StoreFailure {
  ok: false;
  /** What is wrong, one sentence each. */
  problems: string[];
  /** Every record in the store, exactly as it was read. */
  records: unknown[];
}

export type Decoded = { ok: true; projects: Project[] } | StoreFailure;

/** The projects in the stored records, in name order, or why they cannot be read. */
export function decodeRecords(records: readonly unknown[]): Decoded {
  const problems: string[] = [];
  const projects: Project[] = [];
  records.forEach((record, i) => {
    const r = record as Partial<StoredRecord> | null;
    if (typeof r !== "object" || r === null || r.v !== STORED_VERSION) {
      const v = typeof r === "object" && r !== null ? r.v : undefined;
      problems.push(
        `Stored record ${i + 1} has format version ${JSON.stringify(v) ?? "(none)"}; this version of the app reads ${STORED_VERSION}.`
      );
      return;
    }
    const read = readProject(r.project, i);
    if (read.project) projects.push(read.project);
    else problems.push(...read.problems);
  });
  return problems.length
    ? { ok: false, problems, records: [...records] }
    : { ok: true, projects: projects.sort(byName) };
}

/**
 * Whether an import may still replace this stored record: it is gone already, or it is still the
 * untouched first-visit project. Checked inside the import's transaction, so a task added to it in
 * another tab since the file was read is never deleted.
 */
export function isReplaceable(record: unknown): boolean {
  if (record === undefined) return true;
  const decoded = decodeRecords([record]);
  return decoded.ok && isUntouchedFirst(decoded.projects);
}

export type Loaded =
  | {
      ok: true;
      /** Never empty, in name order. */
      projects: Project[];
      /** The store was empty, so the first visit's empty "My tasks" was made and saved. */
      created: boolean;
    }
  | StoreFailure;

// ---- IndexedDB ----

const { writing, request, announce, onChange } = openStore({
  name: DB_NAME,
  version: DB_VERSION,
  store: STORE,
  upgrade: (db, oldVersion) => {
    if (oldVersion < 1) db.createObjectStore(STORE, { keyPath: "project.id" });
  },
  channel: CHANNEL,
  openError: "Could not open the task store.",
});

/** Calls `listener` whenever another tab of the app changes the store. Returns an unsubscribe. */
export const onStoreChange = onChange;

/**
 * Every project, in name order. An empty store (the first visit) gets the empty "My tasks" project,
 * saved in the same transaction as the read, so two tabs opening at once make only one.
 * Rejects only when the database cannot be used at all.
 */
export async function loadProjects(newId: () => string): Promise<Loaded> {
  const loaded = await writing(async (store): Promise<Loaded> => {
    const decoded = decodeRecords(await request(store.getAll()));
    if (!decoded.ok) return decoded;
    if (decoded.projects.length) return { ...decoded, created: false };
    const first = emptyProject(newId());
    store.put(encodeRecord(first));
    return { ok: true, projects: [first], created: true };
  });
  if (loaded.ok && loaded.created) announce();
  return loaded;
}

/** Saves one whole project, new or changed. */
export async function saveProject(project: Project): Promise<void> {
  await saveProjects([project], null);
}

/** What `applyChange` did: the project as stored and as changed, or null for no change. */
export type Updated = { before: Project; after: Project } | null;

/**
 * The decision inside `updateProject`, over the record as read: null when the project is not
 * stored or `change` changes nothing. Throws when the record cannot be read by this version.
 */
export function applyChange(
  record: unknown,
  change: (project: Project) => Project | null
): Updated {
  if (record === undefined) return null;
  const decoded = decodeRecords([record]);
  if (!decoded.ok) throw new Error(decoded.problems.join(" "));
  const before = decoded.projects[0];
  const after = change(before);
  return !after || after === before ? null : { before, after };
}

/**
 * Changes one stored project: reads it, runs `change` on it and saves what it returns, all in
 * one transaction, so a change made in another tab since this one last loaded is never written
 * over. `change` runs synchronously inside the transaction. Resolves with the project before and
 * after once saved, or null when nothing was saved (gone, or no change).
 */
export async function updateProject(
  id: string,
  change: (project: Project) => Project | null
): Promise<Updated> {
  const updated = await writing(async (store) => {
    const result = applyChange(await request(store.get(id)), change);
    if (result) store.put(encodeRecord(result.after));
    return result;
  });
  if (updated) announce();
  return updated;
}

/**
 * Saves several projects at once, all or none (an import), deleting `replace` in the same
 * transaction when given (the untouched first-visit project an import replaces). Rejects, saving
 * nothing, if that project was changed since (in another tab).
 */
export async function saveProjects(projects: readonly Project[], replace: string | null) {
  await writing(async (store) => {
    if (replace !== null) {
      if (!isReplaceable(await request(store.get(replace))))
        throw new Error("The “Tasks” project was changed in another tab. Import the file again.");
      store.delete(replace);
    }
    for (const p of projects) store.put(encodeRecord(p));
  });
  announce();
}

/**
 * Deletes a project. Deleting the last one leaves a new, empty "My tasks" in its place, made in the
 * same transaction and returned; otherwise null.
 */
export async function deleteProject(id: string, newId: () => string): Promise<Project | null> {
  const replacement = await writing(async (store) => {
    store.delete(id);
    if ((await request(store.count())) > 0) return null;
    const first = emptyProject(newId());
    store.put(encodeRecord(first));
    return first;
  });
  announce();
  return replacement;
}

/** Empties the store: the way out of a `StoreFailure`, once what was stored is downloaded. */
export async function clearProjects(): Promise<void> {
  await writing((store) => void store.clear());
  announce();
}
