import {
  getState,
  setState,
  replaceDocument,
  getDocumentRevision,
  subscribeDocument,
} from "./state.js";
import { hasActivePointers, subscribePointerActivity } from "./pointer.js";
import { clearHistory } from "./undo.js";
import {
  listDocuments,
  saveDocument,
  loadDocument,
  loadDocuments,
  loadVersion,
  deleteDocument,
  duplicateDocument,
  reorderDocuments,
  updateMeta,
  importDocuments,
  type DocumentMeta,
} from "./storage.js";
import { serializeProject, readProject } from "./project-file.js";
import { formatExportSvg, type ExportDoc } from "./svg-export.js";
import {
  documentFile,
  documentFileName,
  fileBase,
  isSvgFile,
  libraryFile,
  libraryFileName,
  listed,
  readDocumentFile,
  svgDocument,
  type ImportedDocument,
} from "./document-files.js";
import { escapeAttr, uid } from "./utils.js";
import {
  byId,
  confirmAction,
  downloadText,
  formatBytes,
  formatLocalTime,
  pickFiles,
  readStored,
  registerServiceWorker,
  showProblems,
  writeStored,
} from "@tools/ui";
import { type ProjectFile } from "./types.js";
import { savedView } from "./session.js";
import { setSectionOpen } from "./layout.js";
import { fitToView } from "./zoom.js";
import { rowDotHtml } from "./accordion.js";
import { hydrateImageDimensions } from "./images-panel.js";
import { demoDocument, demoUrl, demosToAdd } from "./demos.js";
import {
  cleanTags,
  docStats,
  markHtml,
  matchesSearch,
  searchWords,
  statsText,
  tagsHit,
} from "./doc-list.js";

/** The document on the canvas. Read by the rest of the app; only this module replaces it. */
export let currentDoc: {
  id: string | null;
  name: string;
  /** Which stored version is on the canvas (its `updated`); null when it is not stored yet. */
  version: number | null;
} = { id: null, name: "", version: null };
const unsaved = () => getDocumentRevision() !== savedSeq;

/* ---------- Documents: autosaved to browser storage, macOS-style ---------- */
const LAST_DOC_KEY = "svg.lastDoc";
/** The demo files this browser has been given, so a deleted one is not given again. */
const DEMOS_KEY = "svg.demos";
const docDirtyEl = byId("doc-dirty");
const docListEl = byId("doc-list");
let docsCache: DocumentMeta[] = [];
let savedSeq = getDocumentRevision();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveChain: Promise<void> = Promise.resolve();

function updateStatus(): void {
  docDirtyEl.classList.toggle("hidden", !unsaved());
}

function scheduleSave(): void {
  updateStatus();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushSave(), 900);
}

/** The last storage failure shown, so one that repeats on every autosave is reported once. */
let lastStorageError = "";

function storageError(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  if (message === lastStorageError) return;
  lastStorageError = message;
  void showProblems("Storage failed", `Could not access browser storage: ${message}`);
}

/** Waits for a storage call: its result, or undefined when it failed (the failure is shown). */
async function stored<T>(op: Promise<T>): Promise<T | undefined> {
  try {
    return await op;
  } catch (err) {
    storageError(err);
    return undefined;
  }
}

function uniqueName(base: string): string {
  const names = new Set(docsCache.map((d) => d.name));
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** What is on the canvas, as it is stored. The deep clone keeps IndexedDB off the live state. */
const currentData = (): ProjectFile => structuredClone(serializeProject(getState()));

/**
 * Writes what is on the canvas to storage. Two tabs may have one document open: the one that
 * saves over a version it never had keeps its drawing as a copy instead, so neither is lost.
 */
async function storeCurrent(): Promise<DocumentMeta> {
  const data = currentData();
  // Drawn on before any document was open (a first visit still fetching its demos).
  currentDoc.id ??= uid("doc");
  currentDoc.name ||= uniqueName("Untitled");
  const { id, name, version } = currentDoc;
  const saved = await saveDocument({ id, name, data, base: version });
  if (saved !== "changed") return saved;
  docsCache = await listDocuments();
  const copy = { id: uid("doc"), name: uniqueName(`${name} copy`) };
  const record = (await saveDocument({ ...copy, data })) as DocumentMeta;
  currentDoc = { ...copy, version: record.updated };
  void showProblems(
    "Kept as a copy",
    `“${name}” was changed in another tab, so your version is now “${copy.name}”.`
  );
  return record;
}

/* ---------- Other tabs ---------- */

/** Tells this site's other tabs that the library changed. */
const others = new BroadcastChannel("svg.documents");
const tellOthers = () => others.postMessage(null);
others.addEventListener("message", () => void followOthers());

/**
 * Takes up what another tab changed: the list, and the open document when nothing here is
 * unsaved. Something unsaved stays, and becomes a copy as it is saved (`storeCurrent`).
 */
async function followOthers(): Promise<void> {
  await refreshDocList();
  const { id, version } = currentDoc;
  const meta = docsCache.find((d) => d.id === id);
  if (!id || !meta) return;
  currentDoc.name = meta.name;
  if (meta.updated === version || unsaved() || hasActivePointers()) return;
  const stored = await loadVersion(id).catch(() => null);
  if (!stored || currentDoc.id !== id || unsaved() || hasActivePointers()) return;
  const { viewport } = getState();
  if (showDocument(id, stored.data, stored.updated)) setState({ viewport });
}

async function refreshDocList(): Promise<void> {
  docsCache = (await stored(listDocuments())) ?? [];
  renderDocList();
}

function renderDocList(): void {
  const active = document.activeElement as HTMLInputElement | null;
  // Don't rebuild the list under a name or tags being edited.
  const editing = active?.closest<HTMLElement>("#doc-list [data-doc-id]")?.dataset.docId;
  if (editing) {
    const stored = docsCache.find((d) => d.id === editing);
    if (active!.classList.contains("doc-title-input") && active!.value !== stored?.name) return;
    if (
      active!.classList.contains("doc-tags-input") &&
      cleanTags(active!.value).join(", ") !== (stored?.tags ?? []).join(", ")
    ) {
      return;
    }
  }
  docListEl.innerHTML = "";
  const last = docsCache.length - 1;
  for (const [i, d] of docsCache.entries()) {
    const isCurrent = d.id === currentDoc.id;
    const li = document.createElement("li");
    li.dataset.docId = d.id;
    const open = expandedDocs.has(d.id);
    li.className = `acc-item doc-row${isCurrent ? " current" : ""}${open ? " expanded" : ""}`;
    const when = formatLocalTime(new Date(d.updated));
    li.title = isCurrent ? `Open since ${when}` : `Open (last saved ${when})`;
    li.innerHTML = `<div class="acc-header-row">
        <button type="button" class="acc-expand-btn" data-doc-expand aria-expanded="${open}" aria-label="Tags and details" title="Tags and details">
          <svg class="chevron" aria-hidden="true"><use href="#icon-chevron-right" /></svg>
        </button>
        ${rowDotHtml("radio", isCurrent, isCurrent ? "This is the open document" : "Open")}
        <span class="doc-name">
          <input type="text" class="acc-title-input doc-title-input" value="${escapeAttr(d.name)}" maxlength="80" aria-label="Document name"${isCurrent ? "" : ' readonly tabindex="-1"'} />
          <span class="acc-title-input doc-title-input doc-name-marks" aria-hidden="true"></span>
        </span>
        <button type="button" class="acc-icon-btn doc-act" data-doc-dup title="Duplicate" aria-label="Duplicate document">
          <svg class="glyph" aria-hidden="true"><use href="#icon-copy" /></svg>
        </button>
        <button type="button" class="acc-icon-btn doc-act" data-doc-save title="Export document" aria-label="Export document">
          <svg class="glyph" aria-hidden="true"><use href="#icon-export" /></svg>
        </button>
        <button type="button" class="acc-icon-btn acc-move" data-doc-move="-1" title="Move up the list" aria-label="Move document up"${i > 0 ? "" : " disabled"}><svg class="glyph" aria-hidden="true"><use href="#icon-chevron-up" /></svg></button>
        <button type="button" class="acc-icon-btn acc-move" data-doc-move="1" title="Move down the list" aria-label="Move document down"${i < last ? "" : " disabled"}><svg class="glyph" aria-hidden="true"><use href="#icon-chevron-down" /></svg></button>
        <button type="button" class="acc-icon-btn acc-trash doc-del" data-doc-delete title="Delete" aria-label="Delete document">
          <svg class="glyph" aria-hidden="true"><use href="#icon-trash" /></svg>
        </button>
      </div>
      <p class="doc-tag-hits" hidden></p>
      <div class="acc-body doc-body">
        <label class="field-row field-row--wide"><span>Tags</span><input type="text" class="doc-tags-input" value="${escapeAttr((d.tags ?? []).join(", "))}" placeholder="icons, arrows" aria-label="Tags, separated by commas" /></label>
        <p class="doc-stats"><span class="doc-stats-content"></span><span class="doc-stats-file"></span></p>
      </div>`;
    docListEl.appendChild(li);
    if (open) void fillStats(li, d);
  }
  applyDocSearch();
}

/**
 * Documents showing their tags and details. Where you are, not part of any document: kept for
 * the session only.
 */
const expandedDocs = new Set<string>();

interface Details {
  /** What is in it: shapes, groups, points, size. */
  content: string;
  /** How large its exported SVG is, in bytes. */
  bytes: number;
}

/** Details of stored documents, kept while the document is unchanged: reading one loads it whole. */
const statsCache = new Map<string, { updated: number; details: Details }>();

/** What the details line reads for a document: its SVG is sized as Export SVG writes it. */
function detailsOf(doc: (ExportDoc & Pick<ProjectFile, "images">) | null): Details {
  const svg = doc ? formatExportSvg(doc, true) : "";
  return { content: statsText(docStats(doc)), bytes: new TextEncoder().encode(svg).length };
}

/** Two lines: what is in the document, then how large its SVG is and when it was saved. */
async function fillStats(li: HTMLElement, d: DocumentMeta): Promise<void> {
  const content = li.querySelector<HTMLElement>(".doc-stats-content");
  const file = li.querySelector<HTMLElement>(".doc-stats-file");
  if (!content || !file) return;
  const when = formatLocalTime(new Date(d.updated));
  let details: Details;
  if (d.id === currentDoc.id) {
    details = detailsOf(getState());
  } else {
    const cached = statsCache.get(d.id);
    if (cached?.updated === d.updated) {
      details = cached.details;
    } else {
      let data: ProjectFile | null;
      try {
        data = await loadDocument(d.id);
      } catch {
        data = null;
      }
      details = detailsOf(data);
      statsCache.set(d.id, { updated: d.updated, details });
    }
  }
  content.textContent = details.content;
  file.textContent = `${formatBytes(details.bytes)} saved ${when}`;
}

/* ---------- Search: names and tags ---------- */

const docSearchBtn = byId<HTMLButtonElement>("btn-doc-search");
const docSearchInput = byId<HTMLInputElement>("doc-search");
const docNoMatch = byId("doc-no-match");

/**
 * Shows only the documents matching the search, with what matched marked: in the name, and -
 * since a folded row hides its tags - the tags that matched on a line of their own under it. ▲
 * and ▼ step through the whole list, so they rest while it is filtered: a step past a hidden
 * document would look like nothing happened.
 */
function applyDocSearch(): void {
  const query = docSearchInput.value.trim();
  const words = searchWords(query);
  let shown = 0;
  for (const li of docListEl.querySelectorAll<HTMLElement>("[data-doc-id]")) {
    const index = docsCache.findIndex((m) => m.id === li.dataset.docId);
    const d = docsCache[index];
    const match = !d || matchesSearch(d, query);
    li.hidden = !match;
    if (match) shown++;
    li.querySelectorAll<HTMLButtonElement>("[data-doc-move]").forEach((b) => {
      b.disabled =
        !!query || (b.dataset.docMove === "-1" ? index <= 0 : index >= docsCache.length - 1);
    });
    const name = li.querySelector<HTMLInputElement>(".doc-title-input:not(.doc-name-marks)");
    const marks = li.querySelector<HTMLElement>(".doc-name-marks");
    if (marks) marks.innerHTML = words.length && name ? markHtml(name.value, words) : "";
    const hits = li.querySelector<HTMLElement>(".doc-tag-hits");
    if (hits) {
      const tags = words.length ? tagsHit(d?.tags, words) : [];
      hits.innerHTML = tags
        .map((t) => `<span class="doc-tag">${markHtml(t, words)}</span>`)
        .join("");
      hits.hidden = !tags.length;
    }
  }
  docNoMatch.hidden = !query || shown > 0;
  // With text in it, the magnifying glass becomes the way to clear it.
  const icon = query ? "icon-clear" : "icon-search";
  const label = query ? "Clear the search" : "Search";
  docSearchBtn.innerHTML = `<svg class="glyph" aria-hidden="true"><use href="#${icon}" /></svg>`;
  docSearchBtn.title = label;
  docSearchBtn.setAttribute("aria-label", label);
}

function clearDocSearch(): void {
  docSearchInput.value = "";
  applyDocSearch();
}

docSearchBtn.addEventListener("click", () => {
  if (docSearchInput.value) clearDocSearch();
  docSearchInput.focus();
});
docSearchInput.addEventListener("input", applyDocSearch);
docSearchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") docSearchInput.blur();
  if (e.key !== "Escape") return;
  e.stopPropagation();
  if (docSearchInput.value) clearDocSearch();
  else docSearchInput.blur();
});
// The open document's name marks what it matches as it is renamed.
docListEl.addEventListener("input", (e) => {
  if ((e.target as HTMLElement).classList?.contains("doc-title-input")) applyDocSearch();
});

function rememberLast(id: string | null): void {
  writeStored(LAST_DOC_KEY, id ?? undefined);
}

function flushSave(force = false): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer);
  if (hasActivePointers()) {
    saveTimer = setTimeout(() => void flushSave(force), 400);
    return saveChain;
  }
  saveChain = saveChain.then(async () => {
    if (!unsaved() && !(force && currentDoc.id)) return;
    const seq = getDocumentRevision();
    const record = await stored(storeCurrent());
    if (!record) return;
    lastStorageError = "";
    currentDoc.version = record.updated;
    savedSeq = seq;
    updateStatus();
    tellOthers();
    if (docsCache.some((doc) => doc.id === record.id)) {
      docsCache = docsCache.map((doc) => (doc.id === record.id ? record : doc));
      renderDocList();
    } else {
      rememberLast(record.id);
      await refreshDocList();
    }
  });
  return saveChain;
}

export function saveNow(): Promise<void> {
  return flushSave(true);
}

/**
 * Saves what is on the canvas before another document takes its place; false to stay on it. When
 * it cannot be saved, leaving it would lose it, so that is asked.
 */
async function readyToLeave(): Promise<boolean> {
  await flushSave();
  // Changed while it was being saved.
  if (unsaved()) await flushSave();
  if (!unsaved()) return true;
  return confirmAction(
    "Not saved",
    `“${currentDoc.name || "Untitled"}” could not be saved. Export it to keep its latest changes, or leave it and lose them.`,
    "Leave"
  );
}

function afterDocumentReplaced(): void {
  void hydrateImageDimensions(getState().images);
  clearHistory();
  savedSeq = getDocumentRevision();
  updateStatus();
}

/** Creates and stores a fresh, named, empty document and switches to it. */
async function createBlankDocument(): Promise<void> {
  docsCache = (await stored(listDocuments())) ?? docsCache;
  replaceDocument();
  fitToView();
  currentDoc = { id: uid("doc"), name: uniqueName("Untitled"), version: null };
  await storeNew();
}

/** Stores the document just put on the canvas, at the top of the list, and makes it the open one. */
async function storeNew(): Promise<void> {
  afterDocumentReplaced();
  const { id, name } = currentDoc;
  const record = await stored(saveDocument({ id: id!, name, data: currentData() }));
  if (record && record !== "changed" && currentDoc.id === id) currentDoc.version = record.updated;
  tellOthers();
  rememberLast(currentDoc.id);
  await refreshDocList();
}

function focusCurrentDocName(): void {
  const input = docListEl.querySelector<HTMLInputElement>(".current .doc-title-input");
  input?.scrollIntoView({ block: "nearest" });
  input?.focus();
  input?.select();
}

async function newDocument(): Promise<void> {
  if (!(await readyToLeave())) return;
  // A filtered list would hide the new document the moment it is made.
  clearDocSearch();
  setSectionOpen("documents", true);
  const st = getState();
  // If the open document is still empty there is no need for another one.
  if (!(currentDoc.id && !st.elements.length && !st.images.length)) await createBlankDocument();
  focusCurrentDocName();
}

/**
 * Opens a stored document; false when it stayed on the one it had, or this one cannot be read.
 * `unasked` is the app's own choice, when nothing is open: it gives way to a document opened, or
 * a drawing begun, while it was read.
 */
async function openDocument(id: string, unasked = false, quiet = false): Promise<boolean> {
  if (id === currentDoc.id) return true;
  if (!(await readyToLeave())) return false;
  const version = await stored(loadVersion(id));
  if (unasked && (currentDoc.id || unsaved())) return true;
  if (!version || !showDocument(id, version.data, version.updated, quiet)) return false;
  renderDocList();
  return true;
}

/** Opens the first document that can be read, or a new one: there is always one to draw on. */
async function openAny(): Promise<void> {
  for (const doc of docsCache) if (await openDocument(doc.id, true, true)) return;
  await createBlankDocument();
}

/** Put already-loaded document data on the canvas, independently of library reads. */
function showDocument(id: string, data: ProjectFile, version: number, quiet = false): boolean {
  try {
    const { version: _version, ...doc } = readProject(data);
    replaceDocument(doc);
  } catch (err) {
    if (!quiet) void showProblems("Not opened", err instanceof Error ? err.message : String(err));
    return false;
  }
  // A document opens showing all of its artboard, whatever view it was last left in.
  fitToView();
  currentDoc = { id, name: docsCache.find((d) => d.id === id)?.name ?? "", version };
  rememberLast(id);
  afterDocumentReplaced();
  return true;
}

async function renameCurrent(raw: string): Promise<void> {
  const name = raw.trim();
  if (!name || name === currentDoc.name || !currentDoc.id) return;
  await flushSave();
  currentDoc.name = name;
  await stored(updateMeta(currentDoc.id, { name }));
  tellOthers();
}

byId("btn-new-doc").addEventListener("click", () => void newDocument());

// Inline rename of the open document's name.
// Enter keeps what was typed in a name or tags field; Esc puts the name back as it was.
docListEl.addEventListener("keydown", (e) => {
  const target = e.target as HTMLInputElement;
  const title = target.classList?.contains("doc-title-input");
  if (!title && !target.classList?.contains("doc-tags-input")) return;
  if (e.key === "Enter") target.blur();
  if (title && e.key === "Escape") {
    target.value = currentDoc.name;
    target.blur();
  }
});
docListEl.addEventListener("change", async (e) => {
  const target = e.target as HTMLInputElement;
  const id = target.closest<HTMLElement>("[data-doc-id]")?.dataset.docId;
  if (id && target.classList?.contains("doc-tags-input")) {
    const tags = cleanTags(target.value);
    target.value = tags.join(", ");
    await stored(updateMeta(id, { tags }));
    tellOthers();
    await refreshDocList();
    return;
  }
  if (!target.classList?.contains("doc-title-input")) return;
  if (!target.value.trim()) target.value = currentDoc.name;
  else await renameCurrent(target.value);
  await refreshDocList();
});

async function duplicateDoc(id: string): Promise<void> {
  if (id === currentDoc.id) await flushSave();
  const name = uniqueName(`${docsCache.find((d) => d.id === id)?.name ?? "Untitled"} copy`);
  await stored(duplicateDocument(id, uid("doc"), name));
  tellOthers();
  await refreshDocList();
}

/** Empty documents are removed without asking; anything with content needs a confirmation. */
async function confirmDelete(id: string): Promise<boolean> {
  const name = docsCache.find((d) => d.id === id)?.name ?? "this document";
  let empty: boolean;
  try {
    const st = getState();
    const data =
      id === currentDoc.id ? { elements: st.elements, images: st.images } : await loadDocument(id);
    empty = !!data && !(data.elements ?? []).length && !(data.images ?? []).length;
  } catch {
    empty = false;
  }
  return (
    empty || confirmAction("Delete document", `Delete “${name}”? This cannot be undone.`, "Delete")
  );
}

/** Moves a document one place up (-1) or down (+1) the list. */
async function moveDoc(id: string, step: number): Promise<void> {
  const ids = docsCache.map((d) => d.id);
  const from = ids.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= ids.length) return;
  [ids[from], ids[to]] = [ids[to]!, ids[from]!];
  await stored(reorderDocuments(ids));
  tellOthers();
  await refreshDocList();
}

async function deleteDoc(id: string): Promise<void> {
  if (!(await confirmDelete(id))) return;
  const wasCurrent = id === currentDoc.id;
  if (wasCurrent) {
    if (saveTimer) clearTimeout(saveTimer);
    savedSeq = getDocumentRevision();
    updateStatus();
  }
  if (!(await stored(deleteDocument(id).then(() => true)))) return;
  tellOthers();
  if (!wasCurrent) {
    await refreshDocList();
    return;
  }
  currentDoc = { id: null, name: "", version: null };
  await refreshDocList();
  await openAny();
}

docListEl.addEventListener("click", async (e) => {
  const target = e.target as HTMLElement;
  const li = target.closest<HTMLElement>("[data-doc-id]");
  const id = li?.dataset.docId;
  if (!id) return;
  if (target.closest("[data-doc-expand]")) {
    if (!expandedDocs.delete(id)) expandedDocs.add(id);
    renderDocList();
    return;
  }
  // The details under a row are for reading and typing tags, not a way to open the document.
  if (!target.closest(".acc-header-row")) return;
  const move = target.closest<HTMLElement>("[data-doc-move]");
  if (move) await moveDoc(id, Number(move.dataset.docMove));
  else if (target.closest("[data-doc-dup]")) await duplicateDoc(id);
  else if (target.closest("[data-doc-save]")) await exportDoc(id);
  else if (target.closest("[data-doc-delete]")) await deleteDoc(id);
  // Anywhere else on another document's row opens it: the dot is not the only way in.
  else if (id !== currentDoc.id) await openDocument(id);
});

/* ---------- Files: one document, or all of them, in and out ---------- */

/** What an SVG export of the open document is saved as. */
export function svgFileName(): string {
  return `${fileBase(currentDoc.name)}.svg`;
}

async function exportDoc(id: string): Promise<void> {
  // The open one as it is on the canvas, so it can be exported when it cannot be saved.
  const data = id === currentDoc.id ? currentData() : await stored(loadDocument(id));
  if (!data) return;
  const meta = docsCache.find((d) => d.id === id);
  const name = meta?.name ?? "Untitled";
  downloadText(
    documentFileName(name),
    JSON.stringify(documentFile({ name, tags: meta?.tags, data })),
    "application/json"
  );
}

/** Every document in one file, in list order: a backup, or a whole library to move. */
async function exportAll(): Promise<void> {
  await flushSave();
  const metadata = docsCache;
  const data = await stored(loadDocuments(metadata.map((doc) => doc.id)));
  if (!data) return;
  const documents = metadata.map((doc, index) => ({
    name: doc.name,
    tags: doc.tags,
    data: doc.id === currentDoc.id ? currentData() : data[index]!,
  }));
  if (!documents.length) return;
  downloadText(libraryFileName(), JSON.stringify(libraryFile(documents)), "application/json");
}

byId("btn-doc-export-all").addEventListener("click", () => void exportAll());

/**
 * Adds every document in the chosen files - single documents and whole libraries alike - beside
 * the ones already here, each with a fresh id and a free name, then opens the first of them.
 */
byId("btn-doc-import").addEventListener("click", async () => {
  await importDocumentFiles(await pickFiles(".json,.svg,application/json,image/svg+xml", true));
});

/**
 * Adds the documents in `files`, then opens the first of them: document files (`.svg.json`, one
 * document or a whole library) and SVG files, each of those a document named after it. What
 * cannot be read is listed afterwards; the rest still comes in.
 */
export async function importDocumentFiles(files: readonly File[]): Promise<void> {
  const incoming: ImportedDocument[] = [];
  const problems: string[] = [];
  for (const file of files) {
    try {
      const text = await file.text();
      incoming.push(...(isSvgFile(file) ? [svgDocument(file.name, text)] : readDocumentFile(text)));
    } catch (err) {
      problems.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (incoming.length) await addDocuments(incoming);
  const leftOut = incoming
    .filter((d) => d.skipped?.length)
    .map((d) => `${d.name}: ${listed(d.skipped!)}`);
  if (problems.length)
    await showProblems("Not imported", "These files could not be read:", problems);
  if (leftOut.length)
    await showProblems(
      "Imported in part",
      "The app cannot hold these, so they were left out:",
      leftOut
    );
}

async function addDocuments(incoming: readonly ImportedDocument[]): Promise<void> {
  const records = await stored(importDocuments(incoming));
  if (!records?.length) return;
  tellOthers();
  const firstId = records[0].id;
  docsCache = records;
  // As for a new one: what comes in must be seen, whatever the list was filtered to.
  clearDocSearch();
  setSectionOpen("documents", true);
  renderDocList();
  if (!(await readyToLeave())) return;
  if (showDocument(firstId, incoming[0].data, records[0].updated)) renderDocList();
}

// Anything that changes the document schedules an autosave; saves wait until the pointer is up.
subscribeDocument(scheduleSave);
subscribePointerActivity(() => {
  if (!hasActivePointers() && unsaved()) scheduleSave();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") void flushSave();
  // A tab put to sleep hears nothing of the others meanwhile.
  else void followOthers();
});
window.addEventListener("beforeunload", (e) => {
  if (unsaved()) {
    void flushSave();
    e.preventDefault();
  }
});

/**
 * Adds the demos this browser has not had yet, at the bottom of the list, in the order they are
 * listed. Without storage to remember them by, none are added: better than adding them again at
 * every start. One that cannot be fetched (offline before a first load) is tried next time.
 */
async function addDemos(): Promise<void> {
  const stored = readStored(DEMOS_KEY);
  // Storage that will not keep the list would hand out every demo again at the next start.
  if (stored === undefined && !writeStored(DEMOS_KEY, [])) return;
  const given = Array.isArray(stored) ? stored.filter((f) => typeof f === "string") : [];
  const added: string[] = [];
  for (const demo of demosToAdd(given)) {
    try {
      const res = await fetch(demoUrl(demo));
      if (!res.ok) continue;
      const data = demoDocument(await res.text());
      await saveDocument({
        id: uid("doc"),
        name: demo.name,
        tags: demo.tags,
        data,
        place: "bottom",
      });
      added.push(demo.file);
    } catch {
      /* tried again next start */
    }
  }
  if (!added.length) return;
  writeStored(DEMOS_KEY, [...given, ...added]);
  docsCache = await listDocuments();
}

/** Opens the last document (or a blank one) and starts the service worker. Call once, last. */
export function startDocuments(): void {
  void openInitialDocument();
  registerServiceWorker();
}

async function openInitialDocument(): Promise<void> {
  setState({ tool: savedView.tool, finalOnly: savedView.finalOnly });
  await refreshDocList();
  const last = readStored(LAST_DOC_KEY);
  const known = typeof last === "string" && docsCache.some((d) => d.id === last);
  // A first visit's library is the demos, and it opens on the first of them, unless something was
  // drawn while they were fetched: that is then the open document. Anyone else's document opens
  // first, and any new demos join the list behind it.
  if (!docsCache.length) await addDemos();
  if (unsaved()) await flushSave();
  if (!currentDoc.id && !(known && (await openDocument(last as string, true)))) await openAny();
  // The view the tab was last showing, but only for the document it was showing it of.
  if (savedView.viewport && savedView.docId === currentDoc.id) {
    setState({ viewport: savedView.viewport });
  }
  await addDemos();
  renderDocList();
}
