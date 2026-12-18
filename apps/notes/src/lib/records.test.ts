import { describe, expect, test } from "bun:test";
import { applySave, decodeRecords, encodeRecord, STORED_VERSION } from "./records.js";
import type { NoteRecord } from "./types.js";

const note = (id: string, rev = 1): NoteRecord => ({
  id,
  title: `T ${id}`,
  text: "body",
  created: 1,
  updated: 2,
  rev,
  pinned: false,
});
const { rev: _, ...mine } = note("a");

describe("decodeRecords", () => {
  test("reads notes in any order", () => {
    const d = decodeRecords([encodeRecord(note("b")), encodeRecord(note("a"))]);
    expect(d.ok && d.notes.map((n) => n.id).sort()).toEqual(["a", "b"]);
  });
  test("an empty store is fine", () => {
    expect(decodeRecords([])).toEqual({ ok: true, notes: [] });
  });
  test("wrong and missing versions fail closed, naming the record", () => {
    const records = [encodeRecord(note("a")), { v: 3, note: note("b") }, { note: note("c") }];
    const d = decodeRecords(records);
    expect(d.ok).toBe(false);
    if (d.ok) return;
    expect(d.problems).toHaveLength(2);
    expect(d.problems[0]).toContain("record 2");
    expect(d.problems[1]).toContain("record 3");
    expect(d.records).toEqual(records);
  });
  test("a version 1 record has no pin: read as not pinned", () => {
    const { pinned: _p, ...old } = note("a");
    expect(decodeRecords([{ v: 1, note: { ...old, pinned: true } }])).toEqual({
      ok: true,
      notes: [note("a")],
    });
  });
  test("a version 2 record must say whether it is pinned", () => {
    const { pinned: _p, ...old } = note("a");
    expect(decodeRecords([{ v: 2, note: old }]).ok).toBe(false);
    const pinned = { ...note("a"), pinned: true };
    expect(decodeRecords([encodeRecord(pinned)])).toEqual({ ok: true, notes: [pinned] });
  });
  test("a malformed note fails closed", () => {
    const d = decodeRecords([{ v: STORED_VERSION, note: { id: "x" } }, null]);
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.problems[0]).toContain("record 1");
      expect(d.problems[1]).toContain("record 2");
    }
  });
});

describe("applySave", () => {
  test("matching rev saves rev + 1", () => {
    expect(applySave(encodeRecord(note("a", 3)), mine, 3)).toEqual({
      kind: "saved",
      note: { ...mine, rev: 4 },
    });
  });
  test("stale rev is a conflict with theirs", () => {
    const theirs = note("a", 5);
    expect(applySave(encodeRecord(theirs), mine, 3)).toEqual({ kind: "conflict", theirs });
  });
  test("force over stale", () => {
    expect(applySave(encodeRecord(note("a", 5)), mine, 3, true)).toEqual({
      kind: "saved",
      note: { ...mine, rev: 6 },
    });
  });
  test("missing: new note, deleted, forced", () => {
    expect(applySave(undefined, mine, 0)).toEqual({ kind: "saved", note: { ...mine, rev: 1 } });
    expect(applySave(undefined, mine, 2)).toEqual({ kind: "deleted" });
    expect(applySave(undefined, mine, 2, true)).toEqual({
      kind: "saved",
      note: { ...mine, rev: 3 },
    });
  });
  test("unreadable throws", () => {
    expect(() => applySave({ v: 9 }, mine, 1)).toThrow();
  });
  test('"missing" stores again only a note that is gone (Keep it)', () => {
    expect(applySave(undefined, mine, 2, "missing")).toEqual({
      kind: "saved",
      note: { ...mine, rev: 3 },
    });
    // Back at another rev: a conflict, never written over.
    const theirs = note("a", 5);
    expect(applySave(encodeRecord(theirs), mine, 2, "missing")).toEqual({
      kind: "conflict",
      theirs,
    });
    // Back exactly as it was: an ordinary save.
    expect(applySave(encodeRecord(note("a", 2)), mine, 2, "missing")).toEqual({
      kind: "saved",
      note: { ...mine, rev: 3 },
    });
  });
});
