/**
 * Diff: wiring. The header, the two sides (files, drops, copy, download, clear), the draft and
 * preferences, the hand-off to JSON, the status line, the Ignore settings' comparison, and JSON
 * mode's Changes card. What is
 * compared and how it is said lives in `lib/`; the views are `@tools/editor/diff`.
 */
import type { Editor, Highlight, Language } from "@tools/editor";
import { createDiffView, textChunks, type DiffChunk, type DiffLayout } from "@tools/editor/diff";
import {
  parse,
  REPAIRS,
  utf8Length,
  type Edit,
  type ParseResult,
  type RepairKind,
} from "@tools/json-core";
import {
  bindMenu,
  byId,
  copyText,
  debounce,
  downloadText,
  dropDraft,
  MAX_DRAFT,
  pickFiles,
  registerServiceWorker,
  writeDraft,
} from "@tools/ui";
import {
  changePath,
  changesText,
  inOrder,
  LIST_LIMIT,
  shownNote,
  valueText,
} from "./lib/changes-list.js";
import { languageFromText, MAX_SIDE, readSideFile, sizeMessage } from "./lib/files.js";
import { bindHeader } from "./lib/header.js";
import { compareJson, type JsonChange } from "./lib/json-compare.js";
import { compareLines, ignoredText, ignoresAny, type Ignore } from "./lib/line-compare.js";
import { notice } from "./lib/notices.js";
import { unifiedPatch } from "./lib/patch.js";
import { readPrefs, writePrefs, type Prefs } from "./lib/prefs.js";
import {
  DRAFT_VERSION,
  readSession,
  writeSession,
  type Mode,
  type Session,
} from "./lib/session.js";

type Side = "before" | "after";
const SIDES: readonly Side[] = ["before", "after"];
const NAME: Record<Side, string> = { before: "Before", after: "After" };

/** What a side's text came with, kept as its editor's tag so undo and redo put it back. */
interface SideTag {
  name: string | null;
  language: Language;
}

/** Wide enough for two texts side by side; below it, Automatic is unified. */
const WIDE = "(width >= 720px)";

const main = byId("main");
const alertEl = byId("alert");
const counter = byId("counter");
const announce = byId("announce");
const statusText = byId("status-text");
const compareJsonBtn = byId<HTMLButtonElement>("compare-json");
const changesCard = byId("changes");
const changesNote = byId("changes-note");
const changesList = byId("changes-list");
const prevBtn = byId<HTMLButtonElement>("prev");
const nextBtn = byId<HTMLButtonElement>("next");
const beforeFold = byId<HTMLButtonElement>("before-fold");

// ---------- State ----------

let prefs: Prefs = readPrefs();
let mode: Mode = "text";
const names: Record<Side, string | null> = { before: null, after: null };
const languages: Record<Side, Language> = { before: null, after: null };
/** A paste into an empty side decides its language once the text is in. */
const pastedIntoEmpty: Record<Side, boolean> = { before: false, after: false };
/** Why a file was refused for a side: shown in its heading until that side changes. */
const fileErrors: Record<Side, string | null> = { before: null, after: null };

const session = readSession();
/** The draft could not be read: say so, and never write over it. */
const draftError = session.error ?? null;
/** The last draft was too large to keep: said until the next change. */
let droppedDraft = session.dropped === true;

const wide = matchMedia(WIDE);

/** Text with something ignored: compared line by line here, not by the diff view. */
function ignoring(): boolean {
  return mode === "text" && ignoresAny(prefs.ignore);
}

function layoutFor(): DiffLayout {
  if (mode === "json" || ignoring()) return "plain";
  return prefs.view ?? (wide.matches ? "split" : "unified");
}

// ---------- The two sides ----------

const restored: Session | null = session.session;
for (const side of SIDES) {
  const text = restored?.[side] ?? "";
  names[side] = restored?.[side === "before" ? "beforeName" : "afterName"] ?? null;
  languages[side] = languageFromText(text);
}
mode = restored?.mode ?? "text";

const diff = createDiffView(byId("merged"), {
  layout: layoutFor(),
  foldUnchanged: prefs.foldUnchanged,
  onChunks: () => {
    showCounter();
    statusSoon();
  },
  before: sideOptions("before", restored?.before ?? ""),
  after: sideOptions("after", restored?.after ?? ""),
});
const editors: Record<Side, Editor> = { before: diff.before, after: diff.after };

function sideOptions(side: Side, text: string) {
  return {
    parent: byId(`${side}-editor`),
    text,
    exact: true,
    invisibles: true,
    label: NAME[side],
    language: languages[side],
    colours: "syntax" as const,
    lineWrapping: prefs.wrap,
    placeholder:
      side === "before"
        ? "Paste or type the text before, or drop a file"
        : "Paste or type the text after, or drop a file",
    tag: { name: names[side], language: languages[side] } satisfies SideTag,
    onTag: (tag: unknown) => restoreTag(side, tag as SideTag),
    onChange: (user: boolean) => changed(side, user),
    onSelection: () => showCounter(),
  };
}

function changed(side: Side, user: boolean): void {
  fileErrors[side] = null;
  droppedDraft = false;
  if (user && pastedIntoEmpty[side]) setLanguage(side, languageFromText(editors[side].text));
  pastedIntoEmpty[side] = false;
  if (mode === "json") {
    jsonCurrent = -1;
    compareSoon();
  } else if (ignoring()) {
    lineCurrent = -1;
    linesSoon();
  }
  showSide(side);
  statusSoon();
  saveSoon();
}

/** Undo or redo went back past an Open, a drop, Clear or Swap: the name and language it set too. */
function restoreTag(side: Side, tag: SideTag): void {
  names[side] = tag.name;
  setLanguage(side, tag.language);
  // The text may be the same, so no change follows to show the name.
  showSide(side);
  saveSoon();
}

function setLanguage(side: Side, language: Language): void {
  languages[side] = language;
  editors[side].setLanguage(language);
}

const plural = (n: number, word: string) =>
  `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

/** "3 comments, 1 trailing comma": the repairs that make a side JSON, most common first. */
function describeEdits(edits: readonly Edit[]): string {
  const counts = new Map<RepairKind, number>();
  for (const e of edits) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, n]) => plural(n, REPAIRS[kind].noun))
    .join(", ");
}

/** Lines as `wc -l` counts them, but a last line without a break counts too: "a\nb\n" is 2. */
function lineTotal(editor: Editor): number {
  return editor.lineCount - (editor.line(editor.lineCount) === "" ? 1 : 0);
}

/** The heading row: file name, line count, and in JSON mode what parsing found. */
function showSide(side: Side): void {
  const editor = editors[side];
  const note = byId(`${side}-note`);
  const parts: string[] = [];
  if (names[side]) parts.push(names[side]!);
  parts.push(plural(lineTotal(editor), "line"));
  let error = false;
  let toJson = false;
  if (fileErrors[side]) {
    parts.push(fileErrors[side]!);
    error = true;
  } else if (mode === "json") {
    const parsed = parsedSides[side];
    if (parsed && !parsed.ok) {
      const { line } = editor.position(parsed.offset);
      parts.push(`Not JSON, line ${line}: ${parsed.message}`);
      error = true;
      toJson = true;
    } else if (parsed?.ok) {
      if (parsed.edits.length) parts.push(`Almost JSON: ${describeEdits(parsed.edits)}`);
      const [first, ...more] = parsed.duplicates;
      if (first) {
        parts.push(
          `Key "${first.key}" repeated at line ${editor.position(first.offset).line}` +
            (more.length ? ` and ${plural(more.length, "more")}` : "") +
            "; the last one counts"
        );
      }
    }
  }
  if (toJson && tooLargeForJson[side]) {
    parts.push("Too large to open in JSON; download it instead");
    toJson = false;
  }
  note.textContent = parts.join(" · ");
  note.dataset.error = String(error);
  byId(`${side}-to-json`).hidden = !toJson;
  // Not editor.text, which would build the whole side as a string at every key.
  byId<HTMLButtonElement>(`${side}-clear`).disabled = lineTotal(editor) === 0;
}

// ---------- Files ----------

function fill(side: Side, text: string, name: string | null, language: Language): void {
  names[side] = name;
  fileErrors[side] = null;
  setLanguage(side, language);
  // One step of undo in that editor, which takes the name and language back with the text.
  editors[side].setText(text, "edit", { name, language } satisfies SideTag);
  showSide(side);
  if (side === "before" && text) foldBefore(main.dataset.layout === "unified");
}

async function open(side: Side, file: File): Promise<void> {
  const read = await readSideFile(file);
  if (!read.ok) {
    fileErrors[side] = read.message;
    showSide(side);
    return;
  }
  fill(side, read.text, file.name, read.language);
}

/** A message in the alert, after the draft's error, which stands while nothing is saved. */
function say(message = ""): void {
  const text = [draftError, message].filter(Boolean).join(" ");
  alertEl.textContent = text;
  alertEl.hidden = !text;
}

/** Which side a drop landed on: a side's editor, or anywhere else (null). */
function sideAt(target: EventTarget | null): Side | null {
  const el = target instanceof Element ? target : null;
  if (el?.closest(".cm-merge-a, #before-editor")) return "before";
  if (el?.closest(".cm-merge-b, #after-editor")) return "after";
  return null;
}

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
document.addEventListener("dragover", (e) => {
  if (hasFiles(e)) e.preventDefault();
});
document.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  const files = [...(e.dataTransfer?.files ?? [])];
  say();
  if (files.length > 2) {
    say("Diff compares two files at a time.");
    return;
  }
  if (files.length === 2) {
    void open("before", files[0]).then(() => open("after", files[1]));
    return;
  }
  const [file] = files;
  if (!file) return;
  void open(sideAt(e.target) ?? (editors.before.text ? "after" : "before"), file);
});

for (const side of SIDES) {
  byId(`${side}-open`).addEventListener("click", async () => {
    const [file] = await pickFiles();
    if (file) await open(side, file);
  });
  const copy = byId(`${side}-copy`);
  copy.addEventListener("click", async () => {
    if (!(await copyText(editors[side].text, copy))) say("The clipboard is unavailable here.");
  });
  byId(`${side}-download`).addEventListener("click", () => {
    downloadText(names[side] ?? `${side}.txt`, editors[side].text);
  });
  byId(`${side}-clear`).addEventListener("click", () => fill(side, "", null, null));
  byId(`${side}-to-json`).addEventListener("click", () => openInJson(side));

  // A paste: refused past the size cap, and into an empty side it decides the language.
  byId(`${side}-card`).addEventListener("paste", (e) => pasting(side, e), true);
}
byId("merged").addEventListener(
  "paste",
  (e) => {
    const side = sideAt(e.target);
    if (side) pasting(side, e);
  },
  true
);

function pasting(side: Side, e: ClipboardEvent): void {
  const text = e.clipboardData?.getData("text/plain") ?? "";
  const editor = editors[side];
  const current = editor.text;
  // The paste replaces the selection: select all and paste a new version of a large file.
  const { from, to } = editor.selection;
  const replaced = utf8Length(current.slice(from, to));
  if (utf8Length(current) - replaced + utf8Length(text) > MAX_SIDE) {
    e.preventDefault();
    e.stopPropagation();
    fileErrors[side] = sizeMessage("That paste");
    showSide(side);
    return;
  }
  pastedIntoEmpty[side] = !current;
}

/** The JSON app keeps a draft of up to 2 MB: a larger side would not survive the trip. */
const jsonTooLarge = (text: string) =>
  utf8Length(JSON.stringify({ version: 1, value: { text } })) > MAX_DRAFT;

function openInJson(side: Side): void {
  const text = editors[side].text;
  if (jsonTooLarge(text)) return;
  save();
  writeDraft("json", 1, { text });
  location.href = "../json/";
}

// ---------- Before's card in the unified view ----------

function foldBefore(folded: boolean): void {
  main.classList.toggle("before-folded", folded);
  beforeFold.setAttribute("aria-expanded", String(!folded));
  beforeFold.title = folded ? "Show Before" : "Hide Before";
  beforeFold.setAttribute("aria-label", beforeFold.title);
}
beforeFold.addEventListener("click", () => foldBefore(!main.classList.contains("before-folded")));

// ---------- Layout and mode ----------

function applyLayout(): void {
  const next = layoutFor();
  const was = main.dataset.layout;
  if (next === was) return;
  diff.setLayout(next);
  main.dataset.layout = next;
  if (next === "unified") foldBefore(!!editors.before.text);
  else foldBefore(false);
  showCounter();
}
wide.addEventListener("change", applyLayout);

function setMode(next: Mode): void {
  if (next === mode) return;
  mode = next;
  main.dataset.mode = mode;
  jsonCurrent = -1;
  applyLayout();
  if (mode === "json") runJson();
  else {
    parsedSides = { before: null, after: null };
    tooLargeForJson = { before: false, after: false };
    for (const side of SIDES) {
      editors[side].setError(null);
      showSide(side);
    }
    changesCard.hidden = true;
    textComparison();
  }
  showHeader();
  showStatus();
  showCounter();
  saveSoon();
}

const header = bindHeader({
  mode: setMode,
  view(view) {
    prefs = { ...prefs, view };
    writePrefs(prefs);
    applyLayout();
    showHeader();
  },
  swap,
  foldUnchanged(on) {
    prefs = { ...prefs, foldUnchanged: on };
    writePrefs(prefs);
    diff.setFoldUnchanged(on);
    showHeader();
  },
  wrap(on) {
    prefs = { ...prefs, wrap: on };
    writePrefs(prefs);
    for (const side of SIDES) editors[side].setLineWrapping(on);
    showHeader();
  },
  pathStyle(style) {
    prefs = { ...prefs, pathStyle: style };
    writePrefs(prefs);
    if (mode === "json") showJson();
    showHeader();
  },
  ignore(what: keyof Ignore, on: boolean) {
    prefs = { ...prefs, ignore: { ...prefs.ignore, [what]: on } };
    writePrefs(prefs);
    if (mode === "text") {
      applyLayout();
      textComparison();
    }
    showHeader();
    showStatus();
    showCounter();
  },
});

function showHeader(): void {
  header.show({ mode, ...prefs });
}

function swap(): void {
  const before = { text: editors.before.text, name: names.before, language: languages.before };
  const after = { text: editors.after.text, name: names.after, language: languages.after };
  fill("before", after.text, after.name, after.language);
  fill("after", before.text, before.name, before.language);
}

// ---------- Moving between changes ----------

/** The change selected in JSON mode, by Previous / Next or the list; -1 for none. */
let jsonCurrent = -1;

function lines(from: number, to: number, editor: Editor): string {
  const first = editor.position(from).line;
  const last = editor.position(Math.max(from, to - 1)).line;
  return first === last ? `line ${first}` : `lines ${first} to ${last}`;
}

function describeChunk(chunk: DiffChunk): string {
  if (chunk.toB > chunk.fromB) return lines(chunk.fromB, chunk.toB, editors.after);
  return `removed, Before ${lines(chunk.fromA, chunk.toA, editors.before)}`;
}

function step(forward: boolean): void {
  if (mode === "json") {
    const count = jsonChanges.length;
    if (!count) return;
    selectJson(
      jsonCurrent < 0
        ? forward
          ? 0
          : count - 1
        : (jsonCurrent + (forward ? 1 : count - 1)) % count
    );
    const change = jsonChanges[jsonCurrent];
    announce.textContent = `Change ${jsonCurrent + 1} of ${count}: ${change.kind} ${changePath(change, prefs.pathStyle)}`;
    return;
  }
  if (ignoring()) {
    const count = lineChunks.length;
    if (!count) return;
    selectLines(
      lineCurrent < 0
        ? forward
          ? 0
          : count - 1
        : (lineCurrent + (forward ? 1 : count - 1)) % count
    );
    announce.textContent = `Change ${lineCurrent + 1} of ${count}: ${describeChunk(lineChunks[lineCurrent])}`;
    return;
  }
  const index = forward ? diff.next() : diff.previous();
  if (index < 0) return;
  const chunks = diff.chunks;
  showCounter();
  announce.textContent = `Change ${index + 1} of ${chunks.length}: ${describeChunk(chunks[index])}`;
}

/** "3 of 12" on a change, "– of 12" between changes, "No changes" with none. */
function showCounter(): void {
  const [count, current] =
    mode === "json"
      ? [jsonChanges.length, jsonCurrent]
      : ignoring()
        ? [lineChunks.length, lineCurrent]
        : [diff.chunks.length, diff.chunks.length ? diff.current() : -1];
  counter.textContent = count
    ? `${current >= 0 ? (current + 1).toLocaleString("en") : "–"} of ${count.toLocaleString("en")}`
    : "No changes";
  prevBtn.disabled = nextBtn.disabled = !count;
}

prevBtn.addEventListener("click", () => step(false));
nextBtn.addEventListener("click", () => step(true));
// From anywhere on the page, before an editor's own keys (Alt-arrows move lines there).
window.addEventListener(
  "keydown",
  (e) => {
    const forward =
      (e.key === "F7" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) ||
      (e.key === "ArrowDown" && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey);
    const back =
      (e.key === "F7" && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) ||
      (e.key === "ArrowUp" && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey);
    if (!forward && !back) return;
    e.preventDefault();
    e.stopPropagation();
    step(forward);
  },
  true
);

// ---------- The status line (text mode) ----------

function showStatus(): void {
  statusSoon.cancel();
  if (mode === "json") {
    showJsonStatus();
    return;
  }
  const before = editors.before.text;
  const after = editors.after.text;
  const said: string[] = [];
  if (droppedDraft) {
    said.push("The texts were too large to keep across a reload: open them again.");
  }
  if (ignoring()) {
    const what = ignoredText(prefs.ignore);
    said.push(
      before !== after && !lineChunks.length
        ? `No differences apart from ${what}.`
        : `Ignoring ${what}.`
    );
    if (lineApproximate) said.push("Large and very different: changes are approximate.");
  } else {
    const hard = notice(before, after);
    if (hard && (before || after)) said.push(hard);
    if (diff.approximate) said.push("Large and very different: changes are approximate.");
  }
  const bothJson = before !== after && isJsonDocument(before) && isJsonDocument(after);
  if (bothJson) said.push("Both sides are JSON.");
  statusText.textContent = said.join(" ");
  compareJsonBtn.hidden = !bothJson;
}
const statusSoon = debounce(showStatus, 300);

/** An object or array, strict or almost JSON. */
function isJsonDocument(text: string): boolean {
  if (languageFromText(text) !== "json") return false;
  const parsed = parsedText(text);
  return parsed.ok && (parsed.root.kind === "object" || parsed.root.kind === "array");
}

compareJsonBtn.addEventListener("click", () => setMode("json"));

// ---------- Ignore: text compared line by line ----------

let lineChunks: DiffChunk[] = [];
let lineApproximate = false;
/** The change selected by Previous / Next; -1 for none. */
let lineCurrent = -1;

/** Text mode after a change of mode or setting: compared here, or by the diff view again. */
function textComparison(): void {
  lineCurrent = -1;
  if (ignoring()) {
    runLines();
    return;
  }
  linesSoon.cancel();
  lineChunks = [];
  lineApproximate = false;
  for (const side of SIDES) editors[side].setHighlights([]);
}

/** Compares the whole texts: the plain editors have no comparison of their own to keep up. */
function runLines(): void {
  linesSoon.cancel();
  const found = compareLines(editors.before.text, editors.after.text, prefs.ignore);
  lineChunks = found.chunks;
  lineApproximate = found.approximate;
  if (lineCurrent >= lineChunks.length) lineCurrent = -1;
  const highlights: Record<Side, Highlight[]> = { before: [], after: [] };
  for (const c of lineChunks) {
    const both = c.toA > c.fromA && c.toB > c.fromB;
    if (c.toA > c.fromA)
      highlights.before.push({
        from: c.fromA,
        to: c.toA,
        class: both ? "diff-changed-a" : "diff-removed",
      });
    if (c.toB > c.fromB)
      highlights.after.push({
        from: c.fromB,
        to: c.toB,
        class: both ? "diff-changed-b" : "diff-added",
      });
  }
  editors.before.setHighlights(highlights.before);
  editors.after.setHighlights(highlights.after);
  showStatus();
  showCounter();
}
const linesSoon = debounce(runLines, 300);

/** Selects a change's lines in both sides; a side it has no lines in gets the caret there. */
function selectLines(index: number): void {
  const c = lineChunks[index];
  if (!c) return;
  lineCurrent = index;
  // Without the last line's break, so the selection ends on the line rather than after it.
  const end = (from: number, to: number) => (to > from ? to - 1 : from);
  editors.before.select(c.fromA, end(c.fromA, c.toA), { focus: false });
  editors.after.select(c.fromB, end(c.fromB, c.toB), { focus: false });
  showCounter();
}

// ---------- JSON mode ----------

/** Null for a side with nothing in it, which is no error: there is nothing to compare yet. */
let parsedSides: Record<Side, ParseResult | null> = { before: null, after: null };
/** A side that does not parse and is too large for the JSON app: decided once per parse. */
let tooLargeForJson: Record<Side, boolean> = { before: false, after: false };

/**
 * The last few texts parsed and what parsing found: the status line and JSON mode both parse
 * each side after every pause, and on a large side only the side that changed is worth it.
 */
const parses: { text: string; result: ParseResult }[] = [];
function parsedText(text: string): ParseResult {
  const at = parses.findIndex((p) => p.text === text);
  // Most recent first, so the side that did not change stays while the other is replaced.
  const entry = at >= 0 ? parses.splice(at, 1)[0] : { text, result: parse(text) };
  parses.unshift(entry);
  parses.length = Math.min(parses.length, 2);
  return entry.result;
}
let jsonChanges: JsonChange[] = [];
let jsonApproximate = false;

function runJson(): void {
  compareSoon.cancel();
  for (const side of SIDES) {
    const text = editors[side].text;
    const parsed = text.trim() ? parsedText(text) : null;
    parsedSides[side] = parsed;
    tooLargeForJson[side] = !!parsed && !parsed.ok && jsonTooLarge(text);
  }
  const a = parsedSides.before;
  const b = parsedSides.after;
  if (a?.ok && b?.ok) {
    const result = compareJson(a.root, b.root);
    jsonChanges = inOrder(result.changes);
    jsonApproximate = result.approximate;
  } else {
    jsonChanges = [];
    jsonApproximate = false;
  }
  if (jsonCurrent >= jsonChanges.length) jsonCurrent = -1;
  showJson();
}
const compareSoon = debounce(runJson, 300);

const HIGHLIGHT: Record<JsonChange["kind"], [string, string]> = {
  added: ["", "diff-added"],
  removed: ["diff-removed", ""],
  changed: ["diff-changed-a", "diff-changed-b"],
};

/** Shows what the last comparison found: headings, errors, highlights, the list. */
function showJson(): void {
  for (const side of SIDES) {
    const parsed = parsedSides[side];
    editors[side].setError(
      parsed && !parsed.ok ? { from: parsed.offset, message: parsed.message } : null
    );
    showSide(side);
  }
  const highlights: Record<Side, Highlight[]> = { before: [], after: [] };
  for (const c of jsonChanges) {
    const [ca, cb] = HIGHLIGHT[c.kind];
    if (c.spanA) highlights.before.push({ ...c.spanA, class: ca });
    if (c.spanB) highlights.after.push({ ...c.spanB, class: cb });
  }
  editors.before.setHighlights(highlights.before);
  editors.after.setHighlights(highlights.after);
  showChanges();
  showJsonStatus();
  showCounter();
}

function showJsonStatus(): void {
  const a = parsedSides.before;
  const b = parsedSides.after;
  compareJsonBtn.hidden = true;
  const said: string[] = [];
  const broken = [a && !a.ok && "Before", b && !b.ok && "After"].filter(Boolean);
  if (broken.length)
    said.push(
      `${broken.join(" and ")} ${broken.length > 1 ? "are" : "is"} not JSON: nothing is compared.`
    );
  else if (!a !== !b) said.push(`${a ? "After" : "Before"} is empty: nothing to compare yet.`);
  else if (a && b && !jsonChanges.length) said.push("No differences in meaning.");
  if (jsonApproximate) said.push("Large arrays: changes are approximate.");
  statusText.textContent = said.join(" ");
}

function showChanges(): void {
  const ok = !!parsedSides.before?.ok && !!parsedSides.after?.ok;
  changesCard.hidden = mode !== "json" || !ok;
  if (changesCard.hidden) return;
  const total = jsonChanges.length;
  changesNote.textContent = shownNote(total) ?? (total ? plural(total, "change") : "No changes");
  byId<HTMLButtonElement>("copy-changes").disabled = !total;
  const before = editors.before.text;
  const after = editors.after.text;
  changesList.replaceChildren(
    ...jsonChanges.slice(0, LIST_LIMIT).map((change, index) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = `diff-row diff-row--${change.kind}`;
      if (index === jsonCurrent) button.setAttribute("aria-current", "true");
      const path = document.createElement("span");
      path.className = "diff-row-path";
      path.textContent = changePath(change, prefs.pathStyle);
      const kind = document.createElement("span");
      kind.className = "diff-row-kind";
      kind.textContent = change.kind;
      button.append(kind, path);
      for (const [label, value] of [
        ["Before", valueText(change.a, before)],
        ["After", valueText(change.b, after)],
      ] as const) {
        if (!value) continue;
        const line = document.createElement("span");
        line.className = `diff-row-value diff-row-value--${label.toLowerCase()}`;
        line.textContent = `${label}: ${value}`;
        button.append(line);
      }
      button.addEventListener("click", () => selectJson(index));
      item.append(button);
      return item;
    })
  );
}

function selectJson(index: number): void {
  jsonCurrent = index;
  const change = jsonChanges[index];
  if (!change) return;
  if (change.spanA) editors.before.select(change.spanA.from, change.spanA.to, { focus: false });
  if (change.spanB) editors.after.select(change.spanB.from, change.spanB.to, { focus: false });
  for (const [k, row] of [...changesList.querySelectorAll(".diff-row")].entries()) {
    if (k === index) {
      row.setAttribute("aria-current", "true");
      row.scrollIntoView({ block: "nearest" });
    } else row.removeAttribute("aria-current");
  }
  showCounter();
}

byId("copy-changes").addEventListener("click", async () => {
  const text = changesText(jsonChanges, editors.before.text, editors.after.text, prefs.pathStyle);
  if (!(await copyText(text, byId("copy-changes")))) say("The clipboard is unavailable here.");
});

// ---------- The patch ----------

bindMenu(byId("patch-btn"), byId("patch-menu"), { align: "end" });

function patch(): { text: string; name: string } {
  const before = editors.before.text;
  const after = editors.after.text;
  const name = names.before ?? "text.txt";
  // Ignoring or not, the patch is of the real differences, so it always gives After exactly.
  const chunks = mode === "json" || ignoring() ? textChunks(before, after) : diff.chunks;
  return { text: unifiedPatch(before, after, name, chunks), name };
}

byId("copy-diff").addEventListener("click", async () => {
  byId("patch-menu").hidePopover();
  const { text } = patch();
  if (!(await copyText(text, byId("patch-btn")))) say("The clipboard is unavailable here.");
});
byId("download-diff").addEventListener("click", () => {
  byId("patch-menu").hidePopover();
  const { text, name } = patch();
  downloadText(`${name}.diff`, text, "text/x-diff");
});
byId("patch-btn").addEventListener("click", () => {
  const none = editors.before.text === editors.after.text;
  byId<HTMLButtonElement>("copy-diff").disabled = none;
  byId<HTMLButtonElement>("download-diff").disabled = none;
});

// ---------- The draft ----------

function save(): void {
  saveSoon.cancel();
  if (draftError) return;
  // While the empty sides still stand for a draft too large to keep, every reload says so.
  if (droppedDraft) {
    dropDraft("diff", DRAFT_VERSION);
    return;
  }
  const before = editors.before.text;
  const after = editors.after.text;
  // Already past what a draft keeps: drop it without building one.
  if (utf8Length(before) + utf8Length(after) > MAX_DRAFT) {
    dropDraft("diff", DRAFT_VERSION);
    return;
  }
  writeSession({
    before,
    after,
    beforeName: names.before,
    afterName: names.after,
    mode,
  });
}
const saveSoon = debounce(save, 500);
addEventListener("pagehide", save);

// ---------- Start ----------

main.dataset.mode = mode;
main.dataset.layout = layoutFor();
say();
for (const side of SIDES) showSide(side);
// A draft with both sides filled opens in the unified view with Before folded to its heading.
foldBefore(main.dataset.layout === "unified" && !!restored?.before && !!restored.after);
if (mode === "json") runJson();
else if (ignoring()) runLines();
showHeader();
showStatus();
showCounter();

registerServiceWorker();
