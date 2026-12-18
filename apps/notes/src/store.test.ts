import { beforeEach, describe, expect, test } from "bun:test";
import { stored } from "./test-idb.js";
import { encodeRecord } from "./lib/records.js";
import type { NoteRecord } from "./lib/types.js";
import { addNotes, clearNotes, deleteNote, loadNotes } from "./store.js";

const note = (id: string, text = "x"): NoteRecord => ({
  id,
  title: id,
  text,
  created: 1,
  updated: 2,
  rev: 1,
  pinned: false,
});

beforeEach(clearNotes);

describe("deleteNote", () => {
  test("removes the note and resolves with it as it was stored", async () => {
    await addNotes([note("a"), note("b")]);
    expect(await deleteNote("a")).toEqual(note("a"));
    expect([...stored().keys()]).toEqual(["b"]);
  });

  test("resolves null when nothing is stored under the ID", async () => {
    expect(await deleteNote("gone")).toBeNull();
  });

  test("a note it cannot read (a newer format) is refused and left stored", async () => {
    const newer = { v: 3, note: { ...note("a"), extra: true } };
    stored().set("a", newer);
    await expect(deleteNote("a")).rejects.toThrow("format version 3");
    await Bun.sleep(5);
    expect(stored().get("a")).toEqual(newer);
    const loaded = await loadNotes();
    expect(loaded.ok).toBe(false);
  });

  test("stores records in the current format", async () => {
    await addNotes([note("a")]);
    expect(stored().get("a")).toEqual(encodeRecord(note("a")));
  });
});
