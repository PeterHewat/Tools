import {
  bindMenu,
  bindSwitch,
  bindToolHelp,
  byId,
  copyText,
  debounce,
  formatBytes,
  onFileDrop,
  pickFiles,
  readDraft,
  readStored,
  registerServiceWorker,
  setOn,
  showMessage,
  showUndo,
  dropUndo,
  writeDraft,
  writeStored,
} from "@tools/ui";
import {
  BATCH_OUTPUTS,
  convert,
  MAX_FILES,
  overLimits,
  readLines,
  torrentSource,
} from "./lib/batch.js";
import type { BatchOutput, Source } from "./lib/batch.js";
import { hashForms } from "./lib/infohash.js";
import {
  buildMagnet,
  buildMinimal,
  checkFields,
  emptyFields,
  FIELD_KEYS,
  parseInput,
  readSelectOnly,
  isSelected,
  selectionRanges,
  toggleSelectOnly,
} from "./lib/magnet.js";
import type { Checked, FieldKey, Fields, Prefs } from "./lib/magnet.js";
import { MAX_TORRENT_BYTES, readTorrent, TOO_LARGE, torrentFields } from "./lib/torrent.js";
import type { Torrent } from "./lib/torrent.js";

bindToolHelp("magnet");
registerServiceWorker();

const TORRENT_TYPES = ".torrent,application/x-bittorrent";
/** Rows drawn in the file table; past that, a filter narrows them. */
const MAX_ROWS = 500;
const DRAFT = 1;
const PREFS_KEY = "tools.magnet.prefs";
const STORAGE_FULL = "Draft could not be remembered (storage unavailable or over 2 MB).";

type View = "link" | "batch";

const input = byId<HTMLTextAreaElement>("input");
const batchInput = byId<HTMLTextAreaElement>("batch-input");
const field = (key: FieldKey) => byId<HTMLInputElement | HTMLTextAreaElement>("f-" + key);

/** Settings for the whole app, read field by field: anything missing takes its default. */
function readPrefs(): Prefs {
  const stored = readStored(PREFS_KEY);
  const base32 =
    !!stored && typeof stored === "object" && "base32" in stored && stored.base32 === true;
  return { base32 };
}
const prefs = readPrefs();

const draft = readDraft("magnet", DRAFT);
const saved = draft.error ? {} : draft.value;
const text = (value: unknown) => (typeof value === "string" ? value : "");

let view: View = saved.view === "batch" ? "batch" : "link";
let batchOutput: BatchOutput = BATCH_OUTPUTS.includes(saved.batchOutput as BatchOutput)
  ? (saved.batchOutput as BatchOutput)
  : "link";
/** The torrent read in this page, if any; only its name outlives a reload. */
let torrent: Torrent | undefined;
let torrentName = text(saved.torrentName);
/** What the input's note says about what was read, kept while fields are edited. */
let inputNote = { text: "", error: false };
let checked: Checked = checkFields(emptyFields());
let showPadding = false;
/** Torrent files opened in Batch, read; they do not outlive a reload. */
let batchFiles: Source[] = [];
let batchFilesOver = 0;
/** Batch's files still to read, in order; trash empties it. */
let batchQueue: File[] = [];
let batchQueued = 0;
let batchDone = 0;
let batchDraining = false;
/** 1 while a file taken from the queue is being read, which counts towards the limit too. */
let batchReadingNow = 0;
/** Bumped by Batch's trash, so a read in flight is dropped rather than added. */
let batchRun = 0;
let batchReading = "";

input.value = text(saved.input);
batchInput.value = text(saved.batchInput);
const savedFields = (saved.fields ?? {}) as Record<string, unknown>;
for (const key of FIELD_KEYS) field(key).value = text(savedFields[key]);
setOn(byId("base32"), prefs.base32);

// ---- Saving -------------------------------------------------------------------------------

function fields(): Fields {
  return Object.fromEntries(FIELD_KEYS.map((key) => [key, field(key).value])) as Fields;
}

function save(): void {
  // An incompatible draft stays as it was: this tab works without saving over it.
  if (draft.error) return;
  const value = {
    view,
    input: input.value,
    fields: fields(),
    torrentName,
    batchInput: batchInput.value,
    batchOutput,
  };
  if (!writeDraft("magnet", DRAFT, value)) {
    const status = byId("draft-status");
    status.hidden = false;
    showMessage(status, STORAGE_FULL, true);
  }
}
const saveSoon = debounce(save, 300);

// ---- Views --------------------------------------------------------------------------------

function showView(): void {
  if (view === "batch") document.documentElement.setAttribute("data-magnet-view", "batch");
  else document.documentElement.removeAttribute("data-magnet-view");
  for (const button of document.querySelectorAll<HTMLElement>("[data-view]"))
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  byId("view-link").hidden = view !== "link";
  byId("view-batch").hidden = view !== "batch";
}
function openView(next: View): void {
  view = next;
  showView();
  if (view === "batch") updateBatch();
  else sizeLink();
  save();
}
for (const button of document.querySelectorAll<HTMLElement>("[data-view]"))
  button.addEventListener("click", () =>
    openView(button.dataset.view === "batch" ? "batch" : "link")
  );

// ---- Link: input, fields, link -------------------------------------------------------------

const plural = (n: number, one: string) =>
  `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
const isEmpty = (f: Fields) => FIELD_KEYS.every((key) => !f[key].trim());

function setInputNote(message: string, error = false): void {
  inputNote = { text: message, error };
  showMessage(byId("input-note"), message, error);
}

function fillFields(values: Fields): void {
  for (const key of FIELD_KEYS) field(key).value = values[key];
  // A field under More that holds something is shown.
  if (values.sources || values.acceptable || values.keywords || values.other)
    byId<HTMLDetailsElement>("more").open = true;
}

/** Reads the input into the fields, replacing them; emptying it clears them. */
function readInput(): void {
  // What was typed wins over a torrent still being read.
  linkReading++;
  torrent = undefined;
  torrentName = "";
  try {
    const parsed = parseInput(input.value);
    if (!parsed) {
      fillFields(emptyFields());
      setInputNote("");
    } else {
      fillFields(parsed.fields);
      setInputNote([parsed.summary, ...parsed.notes].join(" · "));
    }
  } catch (error) {
    fillFields(emptyFields());
    setInputNote((error as Error).message, true);
  }
  update();
  showTorrent();
}

/** Checks the fields and shows their notes, the link and the hash forms. */
function update(): void {
  const current = fields();
  checked = checkFields(current);
  const empty = isEmpty(current);
  const v2Only = !checked.fields.v1.trim() && !!checked.fields.v2.trim();
  for (const key of FIELD_KEYS) {
    const error = empty ? undefined : checked.errors[key];
    const note = byId("f-" + key + "-note");
    let message = error ?? checked.warnings[key] ?? "";
    if (!error && key === "size" && checked.magnet?.size !== undefined)
      message = formatBytes(checked.magnet.size);
    if (!error && key === "selectOnly" && v2Only && current.selectOnly.trim())
      message = "File numbers for a v2-only torrent differ between clients.";
    showMessage(note, message, !!error);
    if (error) field(key).setAttribute("aria-invalid", "true");
    else field(key).removeAttribute("aria-invalid");
  }
  showLink(empty);
  syncChecks();
  saveSoon();
}

function showLink(empty: boolean): void {
  const link = byId<HTMLTextAreaElement>("link");
  const magnet = checked.magnet;
  const value = magnet ? buildMagnet(magnet, prefs) : "";
  link.value = value;
  link.hidden = !empty && !magnet;
  sizeLink();
  byId("link-fix").hidden = empty || !!magnet;
  showMessage(byId("link-note"), magnet ? plural(value.length, "character") : "");
  for (const id of ["link-copy", "copy-minimal"]) byId<HTMLButtonElement>(id).disabled = !magnet;
  if (magnet) byId("to-codes").removeAttribute("aria-disabled");
  else byId("to-codes").setAttribute("aria-disabled", "true");

  const forms = byId("forms");
  forms.replaceChildren();
  for (const form of magnet ? hashForms(magnet) : []) {
    const row = document.createElement("div");
    row.className = "magnet-form";
    const label = document.createElement("span");
    label.className = "magnet-form-label";
    label.textContent = form.label;
    const code = document.createElement("code");
    code.id = "form-" + form.id;
    code.textContent = form.value;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "ui-btn ui-icon-btn";
    copy.setAttribute("aria-label", "Copy " + form.label);
    copy.title = "Copy " + form.label;
    copy.append(copyIcon());
    copy.addEventListener("click", () => void copy_(form.value, copy));
    row.append(label, code, copy);
    forms.append(row);
  }
}

/** The link as tall as it is, which wraps more on a phone; measured while it is shown. */
function sizeLink(): void {
  const link = byId<HTMLTextAreaElement>("link");
  link.style.height = "";
  if (link.value && link.offsetParent) link.style.height = `${link.scrollHeight + 2}px`;
}
window.addEventListener("resize", debounce(sizeLink, 100));

/** The copy icon, cloned from the one the build drew in the link card. */
function copyIcon(): Node {
  return byId("link-copy").querySelector("svg")!.cloneNode(true);
}

async function copy_(value: string, button: HTMLElement, status = byId("link-note")) {
  if (!(await copyText(value, button)))
    showMessage(status, "Clipboard unavailable. Select and copy it.", true);
}

const readSoon = debounce(readInput, 150);
input.addEventListener("input", () => {
  // A torrent still being read is dropped as soon as typing starts, not once it pauses.
  linkReading++;
  saveSoon();
  readSoon();
});
byId("input-clear").addEventListener("click", () => {
  readSoon.flush();
  const was = { input: input.value, fields: fields(), torrent, torrentName, note: inputNote };
  input.value = "";
  readSoon.cancel();
  readInput();
  input.focus();
  if (!was.input.trim() && isEmpty(was.fields)) return;
  showUndo("Cleared", () => {
    if (view !== "link") openView("link");
    // A torrent opened since may still be being read.
    linkReading++;
    input.value = was.input;
    ({ torrent, torrentName } = was);
    fillFields(was.fields);
    // Cleared while it was being read: that reading is gone, so it is not said to go on.
    const reading = was.note.text === READING;
    setInputNote(reading ? "" : was.note.text, was.note.error);
    update();
    showTorrent();
    input.focus();
  });
});
// What is typed into the link's fields after a clear is not replaced by Undo: it goes away.
byId("view-link").addEventListener("input", dropUndo);

for (const key of FIELD_KEYS) {
  const element = field(key);
  element.addEventListener("input", () => {
    if (inputNote.text || input.value.trim()) setInputNote("Fields edited since");
    update();
  });
  // Normalised when left: hashes in lowercase hex, select only merged.
  element.addEventListener("change", () => {
    const result = checkFields(fields());
    if (!result.errors[key] && element.value !== result.fields[key]) {
      element.value = result.fields[key];
      update();
    }
  });
}

byId("link-copy").addEventListener("click", (event) => {
  void copy_(byId<HTMLTextAreaElement>("link").value, event.currentTarget as HTMLElement);
});
byId("copy-minimal").addEventListener("click", (event) => {
  if (checked.magnet)
    void copy_(buildMinimal(checked.magnet, prefs), event.currentTarget as HTMLElement);
});

/** Codes opens on the link, as plain text, in this tab's Codes draft. */
const toCodes = byId<HTMLAnchorElement>("to-codes");
toCodes.addEventListener("click", (event) => {
  event.preventDefault();
  if (!checked.magnet) return;
  const codes = readDraft("codes", 1);
  const kept = codes.error ? {} : codes.value;
  save();
  const written = writeDraft("codes", 1, {
    ...kept,
    type: "text",
    "text-content": buildMagnet(checked.magnet, prefs),
  });
  if (!written)
    return showMessage(
      byId("link-note"),
      "Codes could not be opened on the link: this tab's storage is unavailable or full.",
      true
    );
  location.href = toCodes.href;
});

// ---- Torrent files --------------------------------------------------------------------------

/** Bumped by each read and by typing, so a slow read never shows over what came after it. */
let linkReading = 0;
const READING = "Reading…";

async function openTorrent(file: File, others: number): Promise<void> {
  // A link just typed is read now: read later, it would win over the torrent opened after it.
  readSoon.flush();
  const version = ++linkReading;
  const extra = others ? ` · ${others + 1} files: use Batch for several` : "";
  if (file.size > MAX_TORRENT_BYTES) return setInputNote(TOO_LARGE + extra, true);
  setInputNote(READING);
  try {
    const read = await readTorrent(new Uint8Array(await file.arrayBuffer()));
    if (version !== linkReading) return;
    // What is opened now is not replaced by a clear's Undo.
    dropUndo();
    torrent = read;
    torrentName = read.name || file.name;
    showPadding = false;
    byId<HTMLInputElement>("file-filter").value = "";
    input.value = "";
    readSoon.cancel();
    fillFields(torrentFields(read));
    setInputNote(`${torrentName} · ${formatBytes(read.size)}${extra}`);
    update();
  } catch (error) {
    if (version !== linkReading) return;
    setInputNote(`${file.name}: ${(error as Error).message}${extra}`, true);
  }
  showTorrent();
}

byId("open-torrent").addEventListener("click", async () => {
  const files = await pickFiles(TORRENT_TYPES);
  if (files[0]) void openTorrent(files[0], files.length - 1);
});

const VERSION_NAMES = { v1: "v1", v2: "v2", hybrid: "Hybrid: v1 and v2" };

function showTorrent(): void {
  const card = byId("torrent-card");
  card.hidden = !torrent && !torrentName;
  byId("torrent-body").hidden = !torrent;
  const again = byId("torrent-again");
  again.hidden = !!torrent || !torrentName;
  again.textContent = `${torrentName}: open it again to inspect.`;
  if (!torrent) {
    showMessage(byId("torrent-note"), "");
    return;
  }
  const t = torrent;
  showMessage(byId("torrent-note"), VERSION_NAMES[t.version]);
  const error = byId("torrent-error");
  error.hidden = !t.error;
  error.textContent = t.error ?? "";

  const meta = byId("torrent-meta");
  meta.replaceChildren();
  const row = (term: string, ...values: string[]) => {
    if (!values.length || values.every((v) => !v)) return;
    const dt = document.createElement("dt");
    dt.textContent = term;
    const dd = document.createElement("dd");
    for (const value of values) {
      const line = document.createElement("span");
      line.textContent = value;
      dd.append(line);
    }
    meta.append(dt, dd);
  };
  if (!t.error) {
    row("Name", t.name + (t.nameNotUtf8 ? " (not UTF-8)" : ""));
    row("Size", `${formatBytes(t.size)} (${t.size.toLocaleString("en-US")} bytes)`);
    const padding = t.files.filter((f) => f.padding).length;
    row(
      "Files",
      (t.files.length - padding).toLocaleString("en-US") +
        (padding ? `, and ${plural(padding, "padding file")}` : "")
    );
    if (t.pieceLength !== undefined) row("Piece length", formatBytes(t.pieceLength));
    if (t.pieceCount !== undefined) row("Pieces", t.pieceCount.toLocaleString("en-US"));
    row("Private", t.private ? "Yes" : "No");
    row(
      t.trackers.length > 1 ? "Trackers by tier" : "Trackers",
      ...t.trackers.map((tier, i) =>
        t.trackers.length > 1 ? `${i + 1}. ${tier.join(" · ")}` : tier.join(" · ")
      )
    );
    row("Web seeds", ...t.webSeeds);
    row("Created by", t.createdBy ?? "");
    row("Creation date", t.creationDate ?? "");
    row("Comment", t.comment ?? "");
    row("Source", t.source ?? "");
  }
  const warnings = byId("torrent-warnings");
  warnings.replaceChildren(
    ...t.warnings.map((warning) => {
      const li = document.createElement("li");
      li.textContent = warning;
      return li;
    })
  );
  warnings.hidden = !t.warnings.length;
  showFiles();
}

function showFiles(): void {
  const t = torrent;
  const tbody = byId("files").querySelector("tbody")!;
  tbody.replaceChildren();
  if (!t) return;
  byId("files-wrap").hidden = !!t.error || !t.files.length;
  const padding = t.files.filter((f) => f.padding).length;
  const toggle = byId("show-padding");
  toggle.hidden = !padding || !!t.error;
  toggle.textContent = `${showPadding ? "Hide" : "Show"} ${plural(padding, "padding file")}`;
  const filterInput = byId<HTMLInputElement>("file-filter");
  const listed = t.files.filter((f) => showPadding || !f.padding);
  filterInput.hidden = listed.length <= MAX_ROWS || !!t.error;
  // A hidden filter does not narrow the table, though it keeps what was typed.
  const filter = filterInput.hidden ? "" : filterInput.value.trim().toLowerCase();
  const matching = filter ? listed.filter((f) => f.path.toLowerCase().includes(filter)) : listed;
  const shown = matching.slice(0, MAX_ROWS);
  const selected = currentSelection();
  for (const file of shown) {
    const tr = document.createElement("tr");
    if (file.padding) tr.className = "magnet-padding";
    const pick = document.createElement("td");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.dataset.index = String(file.index);
    box.setAttribute("aria-label", file.path || `File ${file.index}`);
    box.checked = isSelected(selected, file.index);
    pick.append(box);
    const index = document.createElement("td");
    index.textContent = String(file.index);
    const path = document.createElement("td");
    path.textContent = file.path;
    if (file.notUtf8) {
      const mark = document.createElement("span");
      mark.className = "magnet-mark";
      mark.textContent = " not UTF-8";
      path.append(mark);
    }
    const size = document.createElement("td");
    size.textContent = formatBytes(file.size);
    tr.append(pick, index, path, size);
    tbody.append(tr);
  }
  showMessage(
    byId("files-note"),
    t.error || !t.files.length
      ? ""
      : matching.length > shown.length
        ? `${shown.length.toLocaleString("en-US")} of ${matching.length.toLocaleString("en-US")} shown`
        : plural(matching.length, "file")
  );
}

/** Select only as it is now, normalised; empty while it cannot be read. */
function currentSo(): string {
  const so = readSelectOnly(field("selectOnly").value);
  return typeof so === "string" ? so : "";
}
/** The ranges of file numbers Select only holds now, never expanded into each number. */
const currentSelection = () => selectionRanges(currentSo());

/** The file table's ticks follow Select only as it is typed. */
function syncChecks(): void {
  const selected = currentSelection();
  for (const box of byId("files").querySelectorAll<HTMLInputElement>("input[data-index]"))
    box.checked = isSelected(selected, Number(box.dataset.index));
}

byId("files").addEventListener("change", (event) => {
  const box = event.target as HTMLInputElement;
  if (box.dataset.index === undefined) return;
  field("selectOnly").value = toggleSelectOnly(currentSo(), Number(box.dataset.index), box.checked);
  if (inputNote.text || input.value.trim()) setInputNote("Fields edited since");
  update();
});
byId("show-padding").addEventListener("click", () => {
  showPadding = !showPadding;
  showFiles();
});
byId("file-filter").addEventListener("input", debounce(showFiles, 150));

// ---- Batch ----------------------------------------------------------------------------------

function updateBatch(): void {
  const lines = readLines(batchInput.value);
  const result = convert([...lines.sources, ...batchFiles], batchOutput, prefs);
  const output = byId<HTMLTextAreaElement>("batch-output");
  output.value = result.lines.join("\n");
  byId<HTMLButtonElement>("batch-copy").disabled = !result.lines.length;
  const total = lines.sources.length + batchFiles.length;
  const summary = total
    ? `${result.lines.length.toLocaleString("en-US")} converted, ${plural(result.errors.length, "error")}`
    : "";
  const over = overLimits(lines.over, batchFilesOver);
  showMessage(byId("batch-count"), [summary, ...over].filter(Boolean).join(". "), !!over.length);
  const list = byId("batch-errors");
  const shown = result.errors.slice(0, 1000);
  list.replaceChildren(
    ...shown.map((error) => {
      const li = document.createElement("li");
      li.textContent = error;
      return li;
    })
  );
  if (result.errors.length > shown.length) {
    const li = document.createElement("li");
    li.textContent = `and ${plural(result.errors.length - shown.length, "more error")}`;
    list.append(li);
  }
  list.hidden = !result.errors.length;
  for (const button of document.querySelectorAll<HTMLElement>("[data-output]"))
    button.setAttribute("aria-pressed", String(button.dataset.output === batchOutput));
  showMessage(
    byId("batch-files"),
    batchReading || (batchFiles.length ? plural(batchFiles.length, "torrent file") + " read" : "")
  );
}

/**
 * Queues torrent files for Batch, up to the limit counting those already read or waiting; files
 * opened or dropped while others are read join the end of the queue.
 */
function addBatchFiles(files: File[]): void {
  const room = Math.max(0, MAX_FILES - batchFiles.length - batchQueue.length - batchReadingNow);
  const taken = files.slice(0, room);
  batchFilesOver += files.length - taken.length;
  batchQueue.push(...taken);
  batchQueued += taken.length;
  if (!batchDraining) void drainBatch();
  else if (files.length > taken.length) updateBatch();
}

/** Reads Batch's queue one file after another, then converts. */
async function drainBatch(): Promise<void> {
  batchDraining = true;
  const run = batchRun;
  while (batchQueue.length) {
    const file = batchQueue.shift()!;
    batchReading = `Reading ${++batchDone} of ${batchQueued}…`;
    showMessage(byId("batch-files"), batchReading);
    batchReadingNow = 1;
    const source = await readSource(file);
    if (run !== batchRun) return;
    batchReadingNow = 0;
    batchFiles.push(source);
  }
  batchDraining = false;
  batchQueued = batchDone = 0;
  batchReading = "";
  updateBatch();
}

async function readSource(file: File): Promise<Source> {
  if (file.size > MAX_TORRENT_BYTES) return { label: file.name, error: TOO_LARGE };
  try {
    return torrentSource(file.name, await readTorrent(new Uint8Array(await file.arrayBuffer())));
  } catch (error) {
    return { label: file.name, error: (error as Error).message };
  }
}

const batchSoon = debounce(updateBatch, 150);
batchInput.addEventListener("input", () => {
  saveSoon();
  batchSoon();
});
byId("batch-open").addEventListener("click", async () => {
  const files = await pickFiles(TORRENT_TYPES, true);
  if (files.length) addBatchFiles(files);
});
byId("batch-clear").addEventListener("click", () => {
  const was = { input: batchInput.value, files: batchFiles, over: batchFilesOver };
  batchInput.value = "";
  batchFiles = [];
  batchFilesOver = 0;
  batchQueue = [];
  batchQueued = batchDone = 0;
  batchDraining = false;
  batchReadingNow = 0;
  batchReading = "";
  batchRun++;
  updateBatch();
  save();
  batchInput.focus();
  if (!was.input.trim() && !was.files.length) return;
  showUndo("Cleared", () => {
    if (view !== "batch") openView("batch");
    batchInput.value = was.input;
    // Files opened since join those put back, within the limit, as do those still to read.
    const files = [...was.files, ...batchFiles];
    batchFiles = files.slice(0, MAX_FILES);
    const room = MAX_FILES - batchFiles.length - batchReadingNow;
    const left = batchQueue.splice(Math.max(0, room)).length;
    batchQueued -= left;
    batchFilesOver += was.over + files.length - batchFiles.length + left;
    updateBatch();
    save();
    batchInput.focus();
  });
});
byId("view-batch").addEventListener("input", dropUndo);
for (const button of document.querySelectorAll<HTMLElement>("[data-output]"))
  button.addEventListener("click", () => {
    batchOutput = button.dataset.output as BatchOutput;
    updateBatch();
    save();
  });
byId("batch-copy").addEventListener("click", (event) => {
  void copy_(
    byId<HTMLTextAreaElement>("batch-output").value,
    event.currentTarget as HTMLElement,
    byId("batch-count")
  );
});

// ---- Files dropped, settings ----------------------------------------------------------------

onFileDrop(document.body, (files) => {
  if (!files.length) return;
  if (view === "batch") addBatchFiles(files);
  else void openTorrent(files[0], files.length - 1);
});

bindMenu(byId("settings-toggle"), byId("settings"), { align: "end" });
bindSwitch(byId("base32"), (on) => {
  prefs.base32 = on;
  writeStored(PREFS_KEY, prefs);
  update();
  updateBatch();
});

// ---- Start ----------------------------------------------------------------------------------

if (draft.error) {
  const status = byId("draft-status");
  status.hidden = false;
  showMessage(status, draft.error, true);
} else if (draft.dropped) {
  const status = byId("draft-status");
  status.hidden = false;
  showMessage(status, STORAGE_FULL, true);
}
if ((["sources", "acceptable", "keywords", "other"] as const).some((key) => field(key).value))
  byId<HTMLDetailsElement>("more").open = true;
showView();
update();
showTorrent();
updateBatch();
window.addEventListener("pagehide", () => {
  // What was typed is read first, so the fields kept match it.
  readSoon.flush();
  saveSoon.cancel();
  save();
});
