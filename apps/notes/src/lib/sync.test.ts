import { describe, expect, test } from "bun:test";
import { copyTitle, syncOpen, topBar } from "./sync.js";
import type { NoteRecord } from "./types.js";

const note = (id: string, rev: number): NoteRecord => ({
  id,
  title: id,
  text: "",
  created: 1,
  updated: 2,
  rev,
  pinned: false,
});

describe("syncOpen", () => {
  test("the same rev: nothing to do", () => {
    expect(syncOpen({ id: "a", rev: 2, dirty: true }, [note("a", 2)])).toEqual({ kind: "none" });
  });

  test("a newer rev and no edits here: load it", () => {
    const theirs = note("a", 3);
    expect(syncOpen({ id: "a", rev: 2, dirty: false }, [note("b", 1), theirs])).toEqual({
      kind: "load",
      note: theirs,
    });
  });

  test("a newer rev with edits here: a conflict", () => {
    expect(syncOpen({ id: "a", rev: 2, dirty: true }, [note("a", 3)])).toEqual({
      kind: "conflict",
    });
  });

  test("gone from the store: deleted", () => {
    expect(syncOpen({ id: "a", rev: 2, dirty: false }, [note("b", 1)])).toEqual({
      kind: "deleted",
    });
  });

  test("a note never stored is not compared", () => {
    expect(syncOpen({ id: "a", rev: 0, dirty: true }, [])).toEqual({ kind: "none" });
    expect(syncOpen({ id: "a", rev: 0, dirty: true }, [note("a", 1)])).toEqual({ kind: "none" });
  });
});

describe("copyTitle", () => {
  test("adds the suffix", () => {
    expect(copyTitle("Shopping")).toBe("Shopping (copy)");
  });

  test("an empty title", () => {
    expect(copyTitle("")).toBe("(copy)");
  });

  test("cut to 200", () => {
    expect(copyTitle("x".repeat(198))).toBe(`${"x".repeat(198)} (`);
    expect(copyTitle("x".repeat(200))).toBe("x".repeat(200));
  });

  test("never splits a surrogate pair", () => {
    const t = copyTitle(`${"x".repeat(199)}😀`);
    expect(t).toBe("x".repeat(199));
  });
});

describe("topBar", () => {
  test("none", () => {
    expect(topBar({})).toBeNull();
  });

  test("conflict over deleted over info over storage", () => {
    expect(topBar({ storage: 1, info: 1, deleted: 1, conflict: 1 })).toBe("conflict");
    expect(topBar({ storage: 1, info: 1, deleted: 1 })).toBe("deleted");
    expect(topBar({ storage: 1, info: 1 })).toBe("info");
    expect(topBar({ storage: 1 })).toBe("storage");
  });
});
