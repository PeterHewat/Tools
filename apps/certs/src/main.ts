import { toBase64 } from "@tools/bytes";
import { createEditor, type Note } from "@tools/editor";
import {
  bindMenu,
  bindTimeFields,
  bindToolHelp,
  byId,
  copyText,
  debounce,
  downloadBlob,
  onFileDrop,
  pickFiles,
  press,
  readDraft,
  registerServiceWorker,
  showMessage,
  writeDraft,
} from "@tools/ui";
import example from "./lib/fixtures/example-chain.pem?raw";
import { buildChain, type Chain } from "./lib/chain.js";
import { checksFor, fingerprintsOf, type Fingerprints } from "./lib/checks.js";
import { plural } from "./lib/der.js";
import {
  fileToText,
  pem,
  readInput,
  removeBlock,
  splitInput,
  type Entry,
  type Item,
  type ReadInput,
} from "./lib/input.js";
import { nameLabel } from "./lib/names.js";
import { resolveCheckAt } from "./lib/time.js";
import { verifySignature, type Verdict } from "./lib/verify.js";
import type { Certificate } from "./lib/x509.js";
import { readPrefs, writePrefs } from "./prefs.js";
import { renderChain, renderChecks, renderDetails } from "./render.js";

bindToolHelp("certs");
bindTimeFields();
registerServiceWorker();

/** This tab's work: the input and the fields that belong to it. */
const DRAFT = 1;
const draft = readDraft("certs", DRAFT);
const prefs = readPrefs();
/** Web Crypto is there (HTTPS or localhost): signatures and fingerprints can be checked. */
const crypto = Boolean(globalThis.crypto?.subtle);
const MAX_FILE = 1024 * 1024;
const LABELS = { certificate: "CERTIFICATE", request: "CERTIFICATE REQUEST" } as const;

const hostname = byId<HTMLInputElement>("hostname");
const atDate = byId<HTMLInputElement>("at-date");
const atTime = byId<HTMLInputElement>("at-time");
const expected = byId<HTMLInputElement>("expected");
const inputNote = byId("input-note");
const draftStatus = byId("draft-status");

const editor = createEditor(byId("input"), {
  label: "Certificates and requests",
  placeholder:
    "Paste PEM certificates or signing requests, Base64, a JSON x5c chain or an openssl s_client transcript; or open a file.",
  lineWrapping: true,
  exact: true,
  onChange: (user) => {
    if (user) changed();
  },
});

// ---------- What was read ----------

let read: ReadInput = { entries: [], leftOut: 0 };
let chain: Chain = { links: new Map(), groups: [] };
let fingerprints: { number: number; fingerprints: Fingerprints }[] | undefined;
let requestVerdicts = new Map<number, Verdict>();
let selected: number | undefined;
let revision = 0;
/** Details sections folded by the person, kept across selections. */
const closed = new Set<string>();

const selectable = (): Entry[] =>
  read.entries.filter((e) => e.block.kind === "certificate" || e.block.kind === "request");
const current = (): Entry | undefined => selectable().find((e) => e.number === selected);
const certificates = (from: ReadInput = read): Map<number, Certificate> =>
  new Map(
    from.entries.flatMap((e) =>
      e.item?.kind === "certificate" ? [[e.number, e.item] as const] : []
    )
  );
const hasPrivateKey = (): boolean => splitInput(editor.text).some((b) => b.kind === "private-key");

/** The count beside Input, or the first error; private keys and blocks left out said too. */
function describeInput(input: ReadInput): void {
  const items = input.entries.filter((e) => e.item);
  const certs = items.filter((e) => e.item!.kind === "certificate").length;
  const requests = items.length - certs;
  const skipped = input.entries.filter((e) => e.block.kind === "skipped" && !e.error).length;
  const parts = [
    certs ? plural(certs, "certificate") : "",
    requests ? plural(requests, "request") : "",
    skipped ? `${skipped} skipped` : "",
    input.leftOut ? `${input.leftOut} more left out (up to 200 are shown)` : "",
  ].filter(Boolean);
  const error = input.entries.find((e) => e.error)?.error;
  if (error) showMessage(inputNote, error, true);
  else
    showMessage(
      inputNote,
      editor.text.trim() ? parts.join(", ") || "No certificate or request found" : ""
    );
  byId("private-key").hidden = !input.entries.some((e) => e.block.kind === "private-key");
}

/** Each block named at its first line; the selected one highlighted; the first fault underlined. */
function decorate(): void {
  const text = editor.text;
  const lineEnd = (at: number) => {
    const end = text.indexOf("\n", at);
    return end < 0 ? text.length : end;
  };
  const notes: Note[] = read.entries.flatMap((entry): Note[] => {
    const { block, item } = entry;
    const ignored = block.ignored ? ` (${block.ignored} ignored)` : "";
    // A bundle is named once, at its first line, for all its certificates.
    if (block.inBundle) {
      const { index, count } = block.inBundle;
      if (index) return [];
      const last = entry.number + count - 1;
      return [
        {
          at: lineEnd(block.from),
          text: `#${entry.number}${count > 1 ? `–#${last}` : ""} ${block.label}: ${plural(count, "certificate")}${ignored}`,
        },
      ];
    }
    let label: string;
    if (block.kind === "private-key") label = `#${entry.number} private key: not kept`;
    else if (entry.error) label = `#${entry.number} not read`;
    else if (block.kind === "skipped")
      label = `#${entry.number} skipped: ${block.label === "Base64" || block.label === "JSON" ? block.reason : block.label}`;
    else
      label = `#${entry.number} ${item!.kind === "request" ? "request " : ""}${nameLabel(item!.subject)}`;
    const warn = block.kind === "private-key" || Boolean(entry.error);
    return [
      {
        at: lineEnd(block.from),
        text: label + ignored,
        ...(warn ? { class: "cm-note-warn" } : {}),
      },
    ];
  });
  editor.setNotes(notes);
  const chosen = current();
  editor.setHighlights(
    chosen
      ? [{ from: chosen.block.from, to: chosen.block.to, class: "certs-selected", line: true }]
      : []
  );
  const fault = read.entries.find((e) => e.errorOffset !== undefined);
  editor.setError(
    fault && fault.errorOffset! < text.length
      ? { from: fault.errorOffset!, to: fault.errorOffset! + 1, message: fault.error ?? "" }
      : null
  );
}

/** The instant checked at: Check at, or now. */
function checkAt(): { at: number; note?: string; error?: string } {
  const now = Date.now();
  const resolved = resolveCheckAt(atDate.value, atTime.value, prefs.zone, now);
  if (resolved.kind === "at")
    return { at: resolved.ms, ...(resolved.note ? { note: resolved.note } : {}) };
  if (resolved.kind === "invalid") return { at: now, error: resolved.reason };
  return { at: now };
}

const fail = (message: string) => showMessage(byId("details-note"), message, true);

/** Chain, Checks and Details from what was read and the fields. */
function render(): void {
  const entries = selectable();
  if (!entries.some((e) => e.number === selected)) selected = entries[0]?.number;
  const { at, note, error } = checkAt();
  byId("copy-all").hidden = !read.entries.some((e) => e.item);
  if (!entries.length) {
    byId("chain").replaceChildren();
    showMessage(
      byId("chain-note"),
      editor.text.trim() ? "" : "Paste or open certificates to see them here."
    );
  } else {
    showMessage(
      byId("chain-note"),
      crypto ? "" : "Web Crypto needs HTTPS or localhost: issuers by name only."
    );
    renderChain(byId("chain"), {
      entries,
      chain,
      selected,
      at,
      zone: prefs.zone,
      onSelect: (number) => {
        selected = number;
        render();
        save();
        const entry = current();
        if (entry) editor.scrollTo(entry.block.from, "nearest");
      },
      onCopyOrder: (numbers, button) => void copyPem(numbers, button),
    });
  }
  const entry = current();
  byId("checks-card").hidden = byId("details-card").hidden = !entry;
  decorate();
  if (!entry) return;
  showMessage(byId("checks-note"), error ?? "", Boolean(error));
  const requestVerdict = requestVerdicts.get(entry.number);
  renderChecks(
    byId("checks"),
    checksFor(entry, {
      at,
      ...(note ? { atNote: note } : {}),
      zone: prefs.zone,
      hostname: hostname.value,
      expected: expected.value,
      crypto,
      chain,
      certs: certificates(),
      ...(fingerprints ? { fingerprints } : {}),
      ...(requestVerdict ? { requestVerdict } : {}),
    }),
    fail
  );
  byId("details-title").textContent = `Details of #${entry.number}`;
  for (const id of ["copy-pem", "download", "to-codec"])
    byId(id).toggleAttribute("hidden", !entry.item);
  showMessage(byId("details-note"), "");
  const own = fingerprints?.find((f) => f.number === entry.number)?.fingerprints;
  renderDetails(byId("details"), {
    entry,
    zone: prefs.zone,
    style: prefs.fingerprints,
    ...(own ? { fingerprints: own } : {}),
    crypto,
    closed,
    onToTime: (link) => toTime(link),
    onCopyPublicKey: (button) => {
      if (!entry.item) return;
      void copyText(pem(entry.item.publicKey.der, "PUBLIC KEY"), button).then((ok) => {
        if (!ok) fail("Clipboard unavailable.");
      });
    },
    fail,
  });
}

/** Reads the input again: blocks, signatures and fingerprints; the latest edit wins. */
async function analyse(): Promise<void> {
  const version = ++revision;
  // The new read is drawn only with its own links: until they are found, the old read stays.
  const next = readInput(editor.text);
  describeInput(next);
  const numbered = [...certificates(next)].map(([number, cert]) => ({ number, cert }));
  const items = next.entries.filter((e) => e.item);
  const [linked, prints, verdicts] = await Promise.all([
    buildChain(numbered, (subject, issuer) => verifySignature(subject, issuer.publicKey)),
    crypto
      ? Promise.all(
          items.map(async (e) => ({
            number: e.number,
            fingerprints: await fingerprintsOf(e.item!),
          }))
        ).catch(() => undefined)
      : Promise.resolve(undefined),
    Promise.all(
      items
        .filter((e) => e.item!.kind === "request")
        .map(async (e) => [e.number, await verifySignature(e.item!, e.item!.publicKey)] as const)
    ),
  ]);
  if (version !== revision) return;
  read = next;
  chain = linked;
  fingerprints = prints;
  requestVerdicts = new Map(verdicts);
  render();
}

const analyseSoon = debounce(() => void analyse(), 150);
const saveSoon = debounce(() => save(), 300);
function changed(): void {
  analyseSoon();
  saveSoon();
}

// ---------- Draft ----------

const FIELDS = { hostname, atDate, atTime, expected } as const;

function save(): void {
  // An incompatible draft stays as it was; a private key is never kept.
  if (draft.error || hasPrivateKey()) return;
  const value: Record<string, unknown> = { input: editor.text, selected: selected ?? null };
  for (const [name, field] of Object.entries(FIELDS)) value[name] = field.value;
  if (!writeDraft("certs", DRAFT, value)) {
    draftStatus.hidden = false;
    showMessage(
      draftStatus,
      "This input is not kept in this tab: it is over the 2 MB draft limit, or storage is unavailable.",
      true
    );
  } else if (!draft.error) draftStatus.hidden = true;
}
// Edits still waiting to be saved are saved on leaving; nothing else is written then.
addEventListener("pagehide", () => saveSoon.flush());

// ---------- Controls ----------

for (const field of Object.values(FIELDS))
  field.addEventListener("input", () => {
    render();
    saveSoon();
  });

function addText(text: string): void {
  const now = editor.text;
  const joined = now.trim() ? now.replace(/\s*$/, "\n\n") + text : text;
  editor.setText(joined, "edit");
  changed();
}

async function openFiles(files: File[]): Promise<void> {
  const problems: string[] = [];
  const texts: string[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE) {
      problems.push(`${file.name}: larger than 1 MiB.`);
      continue;
    }
    const result = fileToText(new Uint8Array(await file.arrayBuffer()), file.name);
    if ("error" in result) problems.push(result.error);
    else texts.push(result.text.trimEnd());
  }
  if (texts.length) addText(texts.join("\n\n") + "\n");
  if (problems.length) {
    // Read now, so the read that was waiting does not replace the problems with the count.
    analyseSoon.cancel();
    await analyse();
    showMessage(inputNote, problems.join(" "), true);
  }
}

byId("open").addEventListener("click", async () => {
  const files = await pickFiles(
    ".pem,.crt,.cer,.der,.csr,.req,.p7b,.p7c,.p12,.pfx,.txt,.json",
    true
  );
  if (files.length) await openFiles(files);
});
onFileDrop(document.querySelector("main")!, (files) => void openFiles(files));

byId("example").addEventListener("click", () => {
  editor.setText(example, "edit");
  hostname.value = "www.example.test";
  selected = 1;
  changed();
});
byId("clear").addEventListener("click", () => {
  editor.setText("", "edit");
  changed();
  editor.focus();
});
byId("remove-key").addEventListener("click", () => {
  let text = editor.text;
  const keys = splitInput(text)
    .filter((b) => b.kind === "private-key")
    .sort((a, b) => b.from - a.from);
  for (const block of keys) text = removeBlock(text, block);
  editor.setText(text, "edit");
  changed();
});

const pemOf = (item: Item) => pem(item.der, LABELS[item.kind]);
async function copyPem(numbers: number[], button: HTMLElement): Promise<void> {
  const byNumber = new Map(read.entries.map((e) => [e.number, e]));
  const text = numbers
    .map((n) => byNumber.get(n)?.item)
    .filter((item): item is Item => Boolean(item))
    .map(pemOf)
    .join("");
  if (!(await copyText(text, button)))
    fail("Clipboard unavailable. Select and copy the PEM in the input.");
}
byId("copy-all").addEventListener(
  "click",
  () =>
    void copyPem(
      read.entries.filter((e) => e.item).map((e) => e.number),
      byId("copy-all")
    )
);
byId("copy-pem").addEventListener("click", () => {
  if (selected !== undefined) void copyPem([selected], byId("copy-pem"));
});

/** A file name from the subject: "example.test.pem", "certificate.der". */
function fileName(item: Item, extension: string): string {
  const base = nameLabel(item.subject)
    .replace(/[^\w.-]+/g, "_")
    .replace(/^[_.]+|[_.]+$/g, "")
    .slice(0, 60);
  return `${base || (item.kind === "request" ? "request" : "certificate")}.${extension}`;
}
const downloadMenu = bindMenu(byId("download"), byId("download-menu"), { align: "end" });
for (const option of byId("download-menu").querySelectorAll<HTMLButtonElement>("[data-format]"))
  option.addEventListener("click", () => {
    downloadMenu.close();
    const item = current()?.item;
    if (!item) return;
    if (option.dataset.format === "der")
      downloadBlob(
        fileName(item, "der"),
        new Blob([new Uint8Array(item.der)], { type: "application/pkix-cert" })
      );
    else
      downloadBlob(
        fileName(item, "pem"),
        new Blob([pemOf(item)], { type: "application/x-pem-file" })
      );
  });

/** Codec opens on the selected certificate's DER, as Base64. */
const toCodec = byId<HTMLAnchorElement>("to-codec");
toCodec.addEventListener("click", (event) => {
  event.preventDefault();
  const item = current()?.item;
  if (!item) return;
  save();
  writeDraft("codec", 1, { source: "base64", value: toBase64(item.der) });
  location.href = toCodec.href;
});

/** Time opens on the selected certificate's two instants, labelled as Time reads them. */
function toTime(link: HTMLAnchorElement): void {
  const item = current()?.item;
  if (item?.kind !== "certificate") return;
  const seconds = (ms: number) => Math.floor(ms / 1000);
  save();
  writeDraft("time", 1, {
    view: "convert",
    input: `notBefore: ${seconds(item.notBefore.ms)}\nnotAfter: ${seconds(item.notAfter.ms)}`,
    unit: "s",
  });
  location.href = link.href;
}

// ---------- Settings ----------

const zoneButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-zone]")];
const printButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-fingerprints]")];
function showPrefs(): void {
  press(zoneButtons, "zone", prefs.zone);
  press(printButtons, "fingerprints", prefs.fingerprints);
}
bindMenu(byId("settings-toggle"), byId("settings"), { align: "end", onOpen: showPrefs });
for (const button of zoneButtons)
  button.addEventListener("click", () => {
    prefs.zone = button.dataset.zone === "local" ? "local" : "utc";
    showPrefs();
    writePrefs(prefs);
    render();
  });
for (const button of printButtons)
  button.addEventListener("click", () => {
    const value = button.dataset.fingerprints;
    prefs.fingerprints = value === "hex" || value === "base64" ? value : "colons";
    showPrefs();
    writePrefs(prefs);
    render();
  });
showPrefs();

/** Someone is using the results: a control there has focus, or text there is selected. */
function inUse(): boolean {
  const selection = getSelection();
  return ["chain", "checks-card", "details-card"].some((id) => {
    const part = byId(id);
    return (
      part.contains(document.activeElement) ||
      (!!selection && !selection.isCollapsed && part.contains(selection.anchorNode))
    );
  });
}

/**
 * "Expires in" and the validity lines keep up with the clock while Check at is empty; not while
 * someone is using the results, since drawing them again would take their focus or selection.
 */
setInterval(() => {
  if (!document.hidden && !atDate.value && !atTime.value && selected !== undefined && !inUse())
    render();
}, 60_000);

// ---------- Start ----------

if (draft.error) {
  draftStatus.hidden = false;
  showMessage(draftStatus, draft.error, true);
} else if (draft.dropped) {
  draftStatus.hidden = false;
  showMessage(draftStatus, "The last input was over the 2 MB draft limit and was not kept.", true);
} else if (draft.found) {
  const value = draft.value;
  const text = (name: string) => (typeof value[name] === "string" ? (value[name] as string) : "");
  editor.setText(text("input"), "new");
  for (const [name, field] of Object.entries(FIELDS)) field.value = text(name);
  if (typeof value.selected === "number") selected = value.selected;
}
void analyse();
