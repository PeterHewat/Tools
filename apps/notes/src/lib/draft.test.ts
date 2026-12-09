import { beforeEach, describe, expect, test } from "bun:test";
import { MAX_DRAFT, readDraft } from "@tools/ui";
import { DRAFT_VERSION, readNotesDraft, writeNotesDraft } from "./draft.js";

beforeEach(() => sessionStorage.clear());
const read = () => readNotesDraft(readDraft("notes", DRAFT_VERSION).value);

describe("notes draft", () => {
  test("nothing stored reads as null", () => {
    expect(read()).toBeNull();
  });
  test("round trip with edits", () => {
    const d = { id: "a", rev: 2, view: "preview" as const, search: "q", title: "T", text: "x" };
    expect(writeNotesDraft(d)).toEqual({ kept: true });
    expect(read()).toEqual(d);
  });
  test("a new note has a null id", () => {
    writeNotesDraft({ id: null, rev: 0, view: "edit", search: "" });
    expect(read()).toEqual({ id: null, rev: 0, view: "edit", search: "" });
  });
  test("too large keeps only id, rev, view, search", () => {
    const d = {
      id: "a",
      rev: 2,
      view: "split" as const,
      search: "q",
      title: "T",
      text: "x".repeat(MAX_DRAFT + 10),
    };
    expect(writeNotesDraft(d)).toEqual({ kept: false });
    expect(read()).toEqual({ id: "a", rev: 2, view: "split", search: "q" });
  });
  test("reads field by field", () => {
    expect(readNotesDraft({ id: 5, rev: -1, view: "x", search: 3, title: 1, text: "t" })).toEqual({
      id: null,
      rev: 0,
      view: "split",
      search: "",
      text: "t",
    });
    expect(readNotesDraft(null)).toBeNull();
    expect(readNotesDraft({})).toBeNull();
  });
});
