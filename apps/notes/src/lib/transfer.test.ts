import { expect, test } from "bun:test";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
  decodeText,
  exportAll,
  fileBase,
  FILE_VERSION,
  importSummary,
  MANIFEST,
  MAX_FILE,
  noteMarkdown,
  parseImport,
  uniqueNames,
  withUnsaved,
  type ImportFile,
  type ImportResult,
} from "./transfer.js";
import type { NoteRecord } from "./types.js";
import { readZip, writeZip, type Deflate, type Inflate, type ZipInput } from "./zip.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const deflate: Deflate = async (data) => new Uint8Array(deflateRawSync(data));
const inflate: Inflate = async (data) => new Uint8Array(inflateRawSync(data));

const note = (over: Partial<NoteRecord>): NoteRecord => ({
  id: "n1",
  title: "Shopping",
  text: "- milk\n",
  created: Date.UTC(2026, 10, 2, 8),
  updated: Date.UTC(2026, 11, 1, 17, 12, 40),
  rev: 3,
  pinned: false,
  ...over,
});

const ok = (r: ImportResult) => {
  if (!r.ok) throw new Error(r.problems.join("\n"));
  return r;
};
const problems = (r: ImportResult) => (r.ok ? [] : r.problems);

test("fileBase removes what file names cannot hold", () => {
  expect(fileBase('a/b:c*?"<>|d', "")).toBe("abcd");
  expect(fileBase("a\\b\u0001c\u007fd", "")).toBe("abcd");
  expect(fileBase("  ..x.. ", "")).toBe("x");
  expect(fileBase("one   two\tthree", "")).toBe("one two three");
});

test("fileBase gives Windows' reserved names a trailing _", () => {
  expect(fileBase("CON", "")).toBe("CON_");
  expect(fileBase("com1", "")).toBe("com1_");
  expect(fileBase("nul.tar", "")).toBe("nul_.tar");
  expect(fileBase("Console", "")).toBe("Console");
});

const bytes = (s: string) => new TextEncoder().encode(s).length;

test("fileBase cuts to 100 code points without splitting a pair, then trims again", () => {
  expect(fileBase("é".repeat(150), "")).toBe("é".repeat(100));
  const cut = fileBase("😀".repeat(150), "");
  expect(cut.isWellFormed()).toBe(true);
  expect(fileBase(`${"a".repeat(98)}. b`, "")).toBe("a".repeat(98));
  expect(fileBase("x\ud800y", "")).toBe("xy");
});

test("fileBase keeps to 240 UTF-8 bytes, on a code point boundary", () => {
  expect(fileBase("", "漢".repeat(150))).toBe("漢".repeat(80));
  expect(fileBase("😀".repeat(150), "")).toBe("😀".repeat(60));
  const mixed = fileBase(`a${"😀".repeat(70)}`, "");
  expect(mixed).toBe(`a${"😀".repeat(59)}`);
  expect(bytes(mixed)).toBeLessThanOrEqual(240);
  // The byte cut can expose a dot or space, which is trimmed again.
  expect(fileBase(`${"漢".repeat(79)} .漢漢`, "")).toBe("漢".repeat(79));
});

test("fileBase falls back to the first line, then Untitled", () => {
  expect(fileBase("", "# Hi\n\ntext")).toBe("Hi");
  expect(fileBase("  ", "\n\n- [ ] **Buy** milk")).toBe("Buy milk");
  expect(fileBase("", "")).toBe("Untitled");
  expect(fileBase("???", "")).toBe("Untitled");
});

test("uniqueNames numbers repeats, ignoring case", () => {
  expect(uniqueNames(["A", "a", "b"], ".md")).toEqual(["A.md", "a (2).md", "b.md"]);
  expect(uniqueNames(["A (2)", "A", "A"], ".md")).toEqual(["A (2).md", "A.md", "A (3).md"]);
});

test("noteMarkdown is the text alone, named from the title", () => {
  expect(noteMarkdown(note({ text: "a\r\nb\rc" }))).toEqual({
    filename: "Shopping.md",
    text: "a\nb\nc",
  });
});

test("exportAll writes one .md per note and the manifest", async () => {
  const now = new Date(2026, 11, 8, 9, 30);
  const notes = [
    note({}),
    note({ id: "n2", title: "shopping", text: "eggs" }),
    note({ id: "n3", title: "", text: "# Plan" }),
  ];
  const { filename, bytes } = await exportAll(notes, now, deflate);
  expect(filename).toBe("notes-2026-12-08.zip");
  const read = await readZip(bytes, { inflate, maxTotal: 1e6 });
  if (!read.ok) throw new Error(read.problem);
  const names = read.entries.map((e) => e.name);
  expect(names).toEqual([MANIFEST, "Shopping.md", "shopping (2).md", "Plan.md"]);
  expect(new TextDecoder().decode(read.entries[2].data)).toBe("eggs");
  const manifest = JSON.parse(new TextDecoder().decode(read.entries[0].data));
  expect(manifest).toEqual({
    format: "tools-notes",
    version: 2,
    exported: now.toISOString(),
    notes: [
      {
        file: "Shopping.md",
        title: "Shopping",
        created: "2026-11-02T08:00:00.000Z",
        updated: "2026-12-01T17:12:40.000Z",
        pinned: false,
      },
      {
        file: "shopping (2).md",
        title: "shopping",
        created: "2026-11-02T08:00:00.000Z",
        updated: "2026-12-01T17:12:40.000Z",
        pinned: false,
      },
      {
        file: "Plan.md",
        title: "",
        created: "2026-11-02T08:00:00.000Z",
        updated: "2026-12-01T17:12:40.000Z",
        pinned: false,
      },
    ],
  });
});

test("withUnsaved puts the open note's edits in place of its stored record", () => {
  const a = note({ id: "a", text: "stored" });
  const b = note({ id: "b" });
  const open = { ...a, text: "typed since", updated: a.updated + 5 };
  expect(withUnsaved([a, b], open)).toEqual([open, b]);
  // Never stored (its first save refused): added.
  const fresh = note({ id: "c", rev: 0, text: "new" });
  expect(withUnsaved([a, b], fresh)).toEqual([a, b, fresh]);
  expect(withUnsaved([a, b], null)).toEqual([a, b]);
});

test("an export imports back with its titles and dates", async () => {
  const notes = [
    note({}),
    note({ id: "n2", title: "", text: "# Plan\r\n", created: 5000, updated: 7000, pinned: true }),
  ];
  const { filename, bytes } = await exportAll(notes, new Date(), deflate);
  const r = ok(await parseImport([{ name: filename, bytes, modified: 0 }], inflate));
  expect(r.notes).toEqual([
    {
      title: "Shopping",
      text: "- milk\n",
      created: notes[0].created,
      updated: notes[0].updated,
      pinned: false,
    },
    { title: "", text: "# Plan\n", created: 5000, updated: 7000, pinned: true },
  ]);
  expect(r.skipped).toBe(0);
  expect(r.loose).toBe(0);
});

const when = new Date(2026, 5, 7, 10, 20, 30);
const manifestZip = async (manifest: unknown, extra: ZipInput[] = []) =>
  writeZip(
    [
      { name: MANIFEST, data: utf8(JSON.stringify(manifest)), modified: when },
      { name: "Shopping.md", data: utf8("milk"), modified: when },
      ...extra,
    ],
    null
  );
const shoppingManifest = (
  over: Record<string, unknown> = {},
  item: Record<string, unknown> = {}
) => ({
  format: "tools-notes",
  version: FILE_VERSION,
  exported: "2026-12-08T09:30:00.000Z",
  notes: [
    {
      file: "Shopping.md",
      title: "Shopping",
      created: "2026-11-02T08:00:00.000Z",
      updated: "2026-12-01T17:12:40.000Z",
      pinned: false,
      ...item,
    },
  ],
  ...over,
});
const asFile = (name: string, bytes: Uint8Array, modified = 0): ImportFile => ({
  name,
  bytes,
  modified,
});

test("a .md the manifest does not list is imported as a loose file", async () => {
  const zip = await manifestZip(shoppingManifest(), [
    { name: "extra/Loose.md", data: utf8("loose"), modified: when },
    { name: "photo.png", data: utf8("png"), modified: when },
  ]);
  const r = ok(await parseImport([asFile("b.zip", zip)], inflate));
  expect(r.notes.map((n) => n.title)).toEqual(["Shopping", "Loose"]);
  expect(r.notes[1]).toEqual({
    title: "Loose",
    text: "loose",
    created: +when,
    updated: +when,
    pinned: false,
  });
  expect(r.loose).toBe(1);
  expect(r.skipped).toBe(1);
});

test("a manifest of another version is a named problem", async () => {
  const zip = await manifestZip(shoppingManifest({ version: 3 }));
  const p = problems(await parseImport([asFile("b.zip", zip)], inflate));
  expect(p).toHaveLength(1);
  expect(p[0]).toContain("b.zip");
  expect(p[0]).toContain("version 3, from a newer version");
});

test("a version 1 manifest has no pins: its notes come in unpinned", async () => {
  const zip = await manifestZip(shoppingManifest({ version: 1 }, { pinned: undefined }));
  const r = ok(await parseImport([asFile("b.zip", zip)], inflate));
  expect(r.notes.map((n) => [n.title, n.pinned])).toEqual([["Shopping", false]]);
});

test("a version 2 manifest must say whether each note is pinned", async () => {
  const zip = await manifestZip(shoppingManifest({}, { pinned: "yes" }));
  const p = problems(await parseImport([asFile("b.zip", zip)], inflate));
  expect(p).toEqual(["“b.zip”: notes.json: “Shopping.md” does not say whether it is pinned."]);
});

test("a manifest naming a missing file is a named problem", async () => {
  const zip = await manifestZip(shoppingManifest({}, { file: "Gone.md" }));
  const p = problems(await parseImport([asFile("b.zip", zip)], inflate));
  expect(p).toHaveLength(1);
  expect(p[0]).toContain("Gone.md");
});

test("a manifest with a date that is not a date is a named problem", async () => {
  const zip = await manifestZip(shoppingManifest({}, { updated: "yesterday" }));
  const p = problems(await parseImport([asFile("b.zip", zip)], inflate));
  expect(p).toHaveLength(1);
  expect(p[0]).toContain("Shopping.md");
});

test("a manifest that is not well formed is a named problem", async () => {
  for (const bad of [
    shoppingManifest({ notes: "x" }),
    shoppingManifest({}, { title: 5 }),
    shoppingManifest({}, { file: undefined }),
    { ...shoppingManifest(), notes: [...shoppingManifest().notes, ...shoppingManifest().notes] },
  ]) {
    const p = problems(await parseImport([asFile("b.zip", await manifestZip(bad))], inflate));
    expect(p.length).toBeGreaterThan(0);
    expect(p[0]).toContain("b.zip");
  }
});

test("a notes.json of another format is an ordinary file in an ordinary zip", async () => {
  const zip = await manifestZip({ format: "something-else", notes: [] });
  const r = ok(await parseImport([asFile("b.zip", zip)], inflate));
  expect(r.notes).toEqual([
    { title: "Shopping", text: "milk", created: +when, updated: +when, pinned: false },
  ]);
  expect(r.skipped).toBe(1);
  expect(r.loose).toBe(0);
});

test("manifest titles are cut to 200 without splitting a pair", async () => {
  const zip = await manifestZip(shoppingManifest({}, { title: `${"a".repeat(199)}😀` }));
  const r = ok(await parseImport([asFile("b.zip", zip)], inflate));
  expect(r.notes[0].title).toBe("a".repeat(199));
});

test("imported titles are one line, without lone surrogates", async () => {
  const zip = await manifestZip(shoppingManifest({}, { title: "Two\r\nlines\there\ud800 too" }));
  const r = ok(await parseImport([asFile("b.zip", zip)], inflate));
  expect(r.notes[0].title).toBe("Two lines here too");
  const loose = ok(await parseImport([asFile("a\nb\tc\udc00.md", utf8("x"))], null));
  expect(loose.notes[0].title).toBe("a b c");
});

test("a newline-heavy manifest title is cut after joining its lines", async () => {
  const zip = await manifestZip(shoppingManifest({}, { title: `${"a\n".repeat(150)}` }));
  const r = ok(await parseImport([asFile("b.zip", zip)], inflate));
  expect(r.notes[0].title).toBe("a ".repeat(100));
});

test("entries Import does not read cannot refuse the zip", async () => {
  const base = await writeZip(
    [
      { name: "photo.png", data: new Uint8Array(5000), modified: when },
      { name: "Note.md", data: utf8("n"), modified: when },
    ],
    deflate
  );
  const patch = (offset: number, value: number, size: 2 | 4) => {
    const copy = base.slice();
    const v = new DataView(copy.buffer);
    const at = v.getUint32(copy.length - 22 + 16, true) + offset;
    if (size === 2) v.setUint16(at, value, true);
    else v.setUint32(at, value, true);
    return copy;
  };
  for (const zip of [
    patch(10, 14, 2), // LZMA
    patch(8, 0x0801, 2), // encrypted
    patch(24, 200 * 1024 * 1024, 4), // declared 200 MB
  ]) {
    const r = ok(await parseImport([asFile("mixed.zip", zip)], null));
    expect(r.notes).toEqual([
      { title: "Note", text: "n", created: +when, updated: +when, pinned: false },
    ]);
    expect(r.skipped).toBe(1);
  }
});

test("a manifest listing a file Import does not read is a named problem", async () => {
  const zip = await manifestZip(shoppingManifest({}, { file: "photo.png" }), [
    { name: "photo.png", data: new Uint8Array(10), modified: when },
  ]);
  const p = problems(await parseImport([asFile("b.zip", zip)], inflate));
  expect(p).toHaveLength(1);
  expect(p[0]).toContain("photo.png");
});

test("decodeText: strict UTF-8, BOM dropped, line ends to \\n", () => {
  expect(decodeText(utf8("﻿a\r\nb\rc\nd"))).toBe("a\nb\nc\nd");
  expect(decodeText(new Uint8Array([0x61, 0xff, 0x62]))).toBeNull();
  expect(decodeText(new Uint8Array([0xc3]))).toBeNull();
  expect(decodeText(utf8("é😀"))).toBe("é😀");
});

test("a loose .txt takes its title from its name and its dates from modified", async () => {
  const r = ok(await parseImport([asFile("dir/Groceries list.txt", utf8("eggs\r\n"), 1234)], null));
  expect(r.notes).toEqual([
    { title: "Groceries list", text: "eggs\n", created: 1234, updated: 1234, pinned: false },
  ]);
});

test("loose files: .md, .markdown and .txt at once, others skipped", async () => {
  const r = ok(
    await parseImport(
      [
        asFile("A.MD", utf8("a")),
        asFile("B.markdown", utf8("b")),
        asFile("C.txt", utf8("c")),
        asFile("D.png", new Uint8Array([0x89, 0x50])),
      ],
      null
    )
  );
  expect(r.notes.map((n) => n.title)).toEqual(["A", "B", "C"]);
  expect(r.skipped).toBe(1);
});

test("a long file name is cut to a 200 character title", async () => {
  const r = ok(await parseImport([asFile(`${"x".repeat(250)}.md`, utf8(""))], null));
  expect(r.notes[0].title).toBe("x".repeat(200));
});

test("zip entries at any depth take the base name as the title", async () => {
  const zip = await writeZip(
    [
      { name: "a/b/Note.md", data: utf8("n"), modified: when },
      { name: "a\\Win.txt", data: utf8("w"), modified: when },
      { name: "__MACOSX/a/b/._Note.md", data: utf8("junk"), modified: when },
      { name: "a/.hidden.md", data: utf8("h"), modified: when },
      { name: "a/b/", data: new Uint8Array(0), modified: when },
    ],
    deflate
  );
  const r = ok(await parseImport([asFile("plain.zip", zip)], inflate));
  expect(r.notes).toEqual([
    { title: "Note", text: "n", created: +when, updated: +when, pinned: false },
    { title: "Win", text: "w", created: +when, updated: +when, pinned: false },
  ]);
  expect(r.skipped).toBe(2);
  expect(r.loose).toBe(0);
});

test("a note over 10 MB comes back from Export all", async () => {
  const big = {
    id: "big",
    title: "Big",
    created: 0,
    updated: 0,
    rev: 1,
    pinned: false,
    text: "a".repeat(MAX_FILE + 1),
  };
  const { filename, bytes } = await exportAll([big], new Date(), null);
  const back = ok(await parseImport([asFile(filename, bytes)], null)).notes;
  expect(back).toHaveLength(1);
  expect(back[0].text.length).toBe(MAX_FILE + 1);
});

test("a file over 10 MB is a problem", async () => {
  const p = problems(await parseImport([asFile("Big.md", new Uint8Array(MAX_FILE + 1))], null));
  expect(p).toHaveLength(1);
  expect(p[0]).toContain("Big.md");
  expect(p[0]).toContain("10 MB");
  expect(
    ok(await parseImport([asFile("Fits.md", new Uint8Array(MAX_FILE))], null)).notes
  ).toHaveLength(1);
});

test("text that is not UTF-8 is a named problem, loose or in a zip", async () => {
  const bad = new Uint8Array([0x61, 0xe9, 0x62]);
  const zip = await writeZip([{ name: "in/Latin.md", data: bad, modified: when }], null);
  const p = problems(await parseImport([asFile("Old.txt", bad), asFile("z.zip", zip)], null));
  expect(p).toHaveLength(2);
  expect(p[0]).toContain("Old.txt");
  expect(p[1]).toContain("z.zip");
  expect(p[1]).toContain("in/Latin.md");
});

test("zip problems name the zip, and nothing is added when one file fails", async () => {
  const zip = await writeZip(
    [{ name: "a.md", data: utf8("a".repeat(100)), modified: when }],
    deflate
  );
  const r = await parseImport([asFile("Good.md", utf8("g")), asFile("packed.zip", zip)], null);
  const p = problems(r);
  expect(p).toHaveLength(1);
  expect(p[0]).toContain("packed.zip");
  expect(p[0]).toContain("a.md");
  expect(problems(await parseImport([asFile("x.zip", utf8("not a zip"))], null))[0]).toContain(
    "x.zip"
  );
});

test("importSummary", () => {
  expect(importSummary({ notes: 1, skipped: 0, loose: 0 })).toBe("Added 1 note.");
  expect(importSummary({ notes: 12, skipped: 3, loose: 0 })).toBe(
    "Added 12 notes. Skipped 3 files that are not Markdown."
  );
  expect(importSummary({ notes: 2, skipped: 1, loose: 1 })).toBe(
    "Added 2 notes. 1 was not in the manifest. Skipped 1 file that is not Markdown."
  );
  expect(importSummary({ notes: 5, skipped: 0, loose: 2 })).toBe(
    "Added 5 notes. 2 were not in the manifest."
  );
  expect(importSummary({ notes: 0, skipped: 2, loose: 0 })).toBe(
    "Added no notes. Skipped 2 files that are not Markdown."
  );
});
