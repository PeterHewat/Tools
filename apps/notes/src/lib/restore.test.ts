import { describe, expect, test } from "bun:test";
import type { NotesDraft } from "./draft.js";
import { restoreOpen } from "./restore.js";
import type { NoteRecord } from "./types.js";

const note = (id: string, over: Partial<NoteRecord> = {}): NoteRecord => ({
  id,
  title: id.toUpperCase(),
  text: `text of ${id}`,
  created: 100,
  updated: 200,
  rev: 3,
  pinned: false,
  ...over,
});

const draft = (over: Partial<NotesDraft> = {}): NotesDraft => ({
  id: null,
  rev: 0,
  view: "split",
  search: "",
  ...over,
});

const base = {
  draft: null as NotesDraft | null,
  notes: [] as NoteRecord[],
  lastNote: null as string | null,
  sort: "changed" as const,
  storage: true,
  now: 5000,
  newId: () => "new-id",
};

describe("restoreOpen without a draft", () => {
  test("no notes opens nothing", () => {
    expect(restoreOpen(base)).toBeNull();
  });

  test("the last note opens, clean", () => {
    const notes = [note("a"), note("b")];
    expect(restoreOpen({ ...base, notes, lastNote: "b" })).toEqual({
      id: "b",
      rev: 3,
      created: 100,
      title: "B",
      text: "text of b",
      dirty: false,
      fresh: false,
    });
  });

  test("a last note no longer stored falls back to the first in the sort", () => {
    const notes = [note("a", { updated: 1 }), note("b", { updated: 9 })];
    expect(restoreOpen({ ...base, notes, lastNote: "gone" })?.id).toBe("b");
  });
});

describe("restoreOpen with a draft and no edits", () => {
  test("the tab's note wins over the last note", () => {
    const notes = [note("a"), note("b")];
    const r = restoreOpen({ ...base, notes, lastNote: "a", draft: draft({ id: "b", rev: 3 }) });
    expect(r?.id).toBe("b");
    expect(r?.dirty).toBe(false);
  });

  test("the tab's note gone: the last note", () => {
    const notes = [note("a")];
    const r = restoreOpen({ ...base, notes, lastNote: "a", draft: draft({ id: "x", rev: 2 }) });
    expect(r?.id).toBe("a");
  });

  test("an empty new note, never stored: falls through to the last note", () => {
    const notes = [note("a")];
    const r = restoreOpen({ ...base, notes, lastNote: "a", draft: draft({ id: "n", rev: 0 }) });
    expect(r?.id).toBe("a");
  });
});

describe("restoreOpen with unsaved edits", () => {
  test("edits to a stored note: dirty, at the draft's base rev", () => {
    const notes = [note("a", { rev: 4 })];
    const r = restoreOpen({
      ...base,
      notes,
      draft: draft({ id: "a", rev: 4, title: "A", text: "changed" }),
    });
    expect(r).toEqual({
      id: "a",
      rev: 4,
      created: 100,
      title: "A",
      text: "changed",
      dirty: true,
      fresh: false,
    });
  });

  test("edits from an older base rev stay at that rev, so the save finds the conflict", () => {
    const notes = [note("a", { rev: 6 })];
    const r = restoreOpen({ ...base, notes, draft: draft({ id: "a", rev: 4, text: "mine" }) });
    expect(r?.rev).toBe(4);
    expect(r?.dirty).toBe(true);
    expect(r?.title).toBe("A");
  });

  test("edits equal to what is stored open clean at the stored rev (saved before a crash)", () => {
    const notes = [note("a", { rev: 5 })];
    const r = restoreOpen({
      ...base,
      notes,
      draft: draft({ id: "a", rev: 4, title: "A", text: "text of a" }),
    });
    expect(r).toMatchObject({ id: "a", rev: 5, dirty: false, fresh: false });
  });

  test("a new note whose first save committed: the stored one, not a duplicate", () => {
    const notes = [note("n", { rev: 1, title: "Shop", text: "milk" })];
    const r = restoreOpen({
      ...base,
      notes,
      draft: draft({ id: "n", rev: 0, title: "Shop", text: "milk and eggs" }),
    });
    expect(r).toEqual({
      id: "n",
      rev: 1,
      created: 100,
      title: "Shop",
      text: "milk and eggs",
      dirty: true,
      fresh: true,
    });
  });

  test("a new note whose first save committed, nothing typed after: clean", () => {
    const notes = [note("n", { rev: 1, title: "Shop", text: "milk" })];
    const r = restoreOpen({
      ...base,
      notes,
      draft: draft({ id: "n", rev: 0, title: "Shop", text: "milk" }),
    });
    expect(r).toMatchObject({ id: "n", rev: 1, dirty: false, fresh: true });
  });

  test("a new note never stored keeps its ID, at rev 0", () => {
    const r = restoreOpen({ ...base, draft: draft({ id: "n", rev: 0, title: "", text: "hi" }) });
    expect(r).toEqual({
      id: "n",
      rev: 0,
      created: 5000,
      title: "",
      text: "hi",
      dirty: true,
      fresh: true,
    });
  });

  test("a new note never stored and empty is not dirty", () => {
    const r = restoreOpen({ ...base, draft: draft({ id: "n", rev: 0, title: "", text: "" }) });
    expect(r).toMatchObject({ id: "n", rev: 0, dirty: false, fresh: true });
  });

  test("edits to a note no longer stored keep its rev, so the save finds it deleted", () => {
    const r = restoreOpen({ ...base, draft: draft({ id: "a", rev: 3, title: "A", text: "x" }) });
    expect(r).toMatchObject({ id: "a", rev: 3, dirty: true, fresh: false, created: 5000 });
  });

  test("a new note emptied, its record dropped as the tab went: an empty new note again", () => {
    // Typed (stored at rev 1), cleared, reloaded before the save: the empty record was deleted.
    const r = restoreOpen({
      ...base,
      draft: draft({ id: "n", rev: 1, fresh: true, created: 42, title: "", text: "" }),
    });
    expect(r).toEqual({
      id: "n",
      rev: 0,
      created: 42,
      title: "",
      text: "",
      dirty: false,
      fresh: true,
    });
  });

  test("a new note stored, edited, reloaded: still new, its creation time kept", () => {
    const notes = [note("n", { rev: 2, title: "", text: "a" })];
    const r = restoreOpen({
      ...base,
      notes,
      draft: draft({ id: "n", rev: 2, fresh: true, created: 100, title: "", text: "ab" }),
    });
    expect(r).toMatchObject({ id: "n", rev: 2, dirty: true, fresh: true, created: 100 });
  });

  test("a new note with text, deleted elsewhere: its save finds it deleted", () => {
    const r = restoreOpen({
      ...base,
      draft: draft({ id: "n", rev: 2, fresh: true, created: 42, title: "", text: "x" }),
    });
    expect(r).toEqual({
      id: "n",
      rev: 2,
      created: 42,
      title: "",
      text: "x",
      dirty: true,
      fresh: true,
    });
  });

  test("a draft without the new-note flag reads it from the rev", () => {
    const r = restoreOpen({ ...base, draft: draft({ id: "a", rev: 3, title: "A", text: "x" }) });
    expect(r?.fresh).toBe(false);
    const n = restoreOpen({ ...base, draft: draft({ id: "n", rev: 0, title: "", text: "x" }) });
    expect(n?.fresh).toBe(true);
  });

  test("edits without an ID get a new one", () => {
    const r = restoreOpen({ ...base, draft: draft({ title: "T", text: "x" }) });
    expect(r).toMatchObject({ id: "new-id", rev: 0, dirty: true, fresh: true });
  });
});

describe("restoreOpen without storage", () => {
  test("the draft's text, at rev 0, never dirty", () => {
    const r = restoreOpen({
      ...base,
      storage: false,
      draft: draft({ id: "k", title: "T", text: "kept" }),
    });
    expect(r).toEqual({
      id: "k",
      rev: 0,
      created: 5000,
      title: "T",
      text: "kept",
      dirty: false,
      fresh: false,
    });
  });

  test("no draft: an empty note", () => {
    const r = restoreOpen({ ...base, storage: false });
    expect(r).toMatchObject({ id: "new-id", title: "", text: "", dirty: false });
  });
});
