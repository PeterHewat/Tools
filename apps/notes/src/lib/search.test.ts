import { describe, expect, test } from "bun:test";
import {
  displayTitle,
  findAll,
  fold,
  foldedNote,
  listTime,
  matches,
  queryWords,
  snippet,
  sortNotes,
} from "./search.js";

describe("fold", () => {
  test("folds case and accents with a map", () => {
    const f = fold("Ça Été");
    expect(f.text).toBe("ca ete");
    expect(f.map[0]).toBe(0);
    expect(f.map[3]).toBe(3);
    expect(f.map[f.text.length]).toBe(6);
  });
  test("keeps the map consistent when lower-casing changes length", () => {
    const f = fold("İx");
    expect(f.map.length).toBe(f.text.length + 1);
    expect(f.map[f.text.length]).toBe(2);
    expect(f.map[f.text.length - 1]).toBe(1);
  });
});

describe("findAll", () => {
  test("maps back to original offsets", () => {
    expect(findAll(fold("Ça Été"), ["ete"])).toEqual([{ from: 3, to: 6 }]);
  });
  test("covers a decomposed accent whole", () => {
    expect(findAll(fold("éte"), ["ete"])).toEqual([{ from: 0, to: 4 }]);
  });
  test("merges overlaps and sorts", () => {
    expect(findAll(fold("abcd"), ["bc", "ab", "cd"])).toEqual([{ from: 0, to: 4 }]);
  });
  test("treats the query literally", () => {
    expect(() => findAll(fold("x (a* y [\\"), queryWords("(a*"))).not.toThrow();
    expect(findAll(fold("x (a* y"), ["(a*"])).toEqual([{ from: 2, to: 5 }]);
    expect(findAll(fold("p [\\ q"), ["[\\"])).toEqual([{ from: 2, to: 4 }]);
  });
});

describe("findAll with expanding characters", () => {
  test("a match inside a Hangul syllable covers it whole", () => {
    expect(findAll(fold("한글"), queryWords("하"))).toEqual([{ from: 0, to: 1 }]);
    expect(findAll(fold("한글"), queryWords("\u1112"))).toEqual([{ from: 0, to: 1 }]);
  });
  test("snippet marks are non-empty", () => {
    const s = snippet("한글", queryWords("하"))!;
    expect(s.marks).toEqual([{ from: 0, to: 1 }]);
  });
});

describe("queryWords / matches", () => {
  test("folds, splits and drops empties", () => {
    expect(queryWords("  Été   Ça ")).toEqual(["ete", "ca"]);
    expect(queryWords("   ")).toEqual([]);
  });
  test("every word in title or text", () => {
    const note = { title: "Groceries", text: "buy Milk" };
    expect(matches(note, ["grocer", "milk"])).toBe(true);
    expect(matches(note, ["grocer", "bread"])).toBe(false);
  });
  test("a note is folded once, however many searches run over it", () => {
    const note = { title: "Été", text: "Ça va" };
    const first = foldedNote(note);
    expect(first).toEqual({ title: "ete", text: "ca va" });
    expect(foldedNote(note)).toBe(first);
    expect(matches(note, ["ete", "va"])).toBe(true);
    expect(foldedNote(note)).toBe(first);
    // A saved note is a new record, folded afresh.
    expect(foldedNote({ ...note, text: "Bien" })).toEqual({ title: "ete", text: "bien" });
  });
  test("an object changed in place is folded again, never matched stale", () => {
    const note = { title: "One", text: "alpha" };
    expect(matches(note, ["alpha"])).toBe(true);
    note.text = "beta";
    expect(matches(note, ["alpha"])).toBe(false);
    expect(matches(note, ["beta"])).toBe(true);
  });
});

describe("snippet", () => {
  test("marks land on original characters after an emoji", () => {
    const text = "😀 hello Wörld";
    const s = snippet(text, queryWords("world"))!;
    expect(s.marks).toHaveLength(1);
    const m = s.marks[0]!;
    expect(s.text.slice(m.from, m.to)).toBe("Wörld");
  });
  test("cuts long text with ellipses", () => {
    const text = "a".repeat(200) + " needle " + "b".repeat(200);
    const s = snippet(text, ["needle"], 40)!;
    expect(s.text.startsWith("…")).toBe(true);
    expect(s.text.endsWith("…")).toBe(true);
    const m = s.marks[0]!;
    expect(s.text.slice(m.from, m.to)).toBe("needle");
  });
  test("null without a match", () => {
    expect(snippet("abc", ["z"])).toBeNull();
    expect(snippet("abc", [])).toBeNull();
  });
  test("newlines become spaces", () => {
    expect(snippet("one\ntwo", ["two"])!.text).toBe("one two");
  });
});

describe("sortNotes", () => {
  const n = (title: string, created: number, updated: number, pinned = false) => ({
    title,
    text: "",
    created,
    updated,
    pinned,
  });
  const notes = [n("Note 10", 1, 3), n("Note 2", 3, 1), n("note 1", 2, 2)];
  test("changed", () => {
    expect(sortNotes(notes, "changed").map((x) => x.title)).toEqual([
      "Note 10",
      "note 1",
      "Note 2",
    ]);
  });
  test("created", () => {
    expect(sortNotes(notes, "created").map((x) => x.title)).toEqual([
      "Note 2",
      "note 1",
      "Note 10",
    ]);
  });
  test("title numeric", () => {
    expect(sortNotes(notes, "title").map((x) => x.title)).toEqual(["note 1", "Note 2", "Note 10"]);
  });
  test("pinned notes first, each group in the sort", () => {
    const some = [...notes, n("Pinned old", 0, 0, true), n("Pinned new", 9, 9, true)];
    expect(sortNotes(some, "changed").map((x) => x.title)).toEqual([
      "Pinned new",
      "Pinned old",
      "Note 10",
      "note 1",
      "Note 2",
    ]);
    expect(sortNotes(some, "title").map((x) => x.title)).toEqual([
      "Pinned new",
      "Pinned old",
      "note 1",
      "Note 2",
      "Note 10",
    ]);
  });
  test("does not mutate", () => {
    sortNotes(notes, "title");
    expect(notes[0]!.title).toBe("Note 10");
  });
});

describe("displayTitle", () => {
  test("uses the title", () => {
    expect(displayTitle({ title: "T", text: "x" })).toEqual({ text: "T", fallback: false });
  });
  test("strips markers from the first line", () => {
    expect(displayTitle({ title: "", text: "## Hello *x*" })).toEqual({
      text: "Hello x",
      fallback: true,
    });
    expect(displayTitle({ title: "", text: "\n\n- [x] **Do** `it` ~~now~~" }).text).toBe(
      "Do it now"
    );
    expect(displayTitle({ title: "", text: "> 1. quoted" }).text).toBe("quoted");
    expect(displayTitle({ title: "", text: "2) item" }).text).toBe("item");
  });
  test("leaves ordinary text alone", () => {
    expect(displayTitle({ title: "", text: "#tag here" }).text).toBe("#tag here");
    expect(displayTitle({ title: "", text: "snake_case and 2*3" }).text).toBe("snake_case and 2*3");
    expect(displayTitle({ title: "", text: ">quote" }).text).toBe(">quote");
  });
  test("falls back to Untitled", () => {
    expect(displayTitle({ title: "", text: "" })).toEqual({ text: "Untitled", fallback: true });
    expect(displayTitle({ title: " ", text: "##" }).text).toBe("Untitled");
  });
});

describe("listTime", () => {
  test("time today, date otherwise", () => {
    const now = new Date(2026, 10, 2, 18, 0);
    expect(listTime(new Date(2026, 10, 2, 14, 5).getTime(), now)).toBe("14:05");
    expect(listTime(new Date(2026, 10, 2, 0, 7).getTime(), now)).toBe("00:07");
    expect(listTime(new Date(2026, 10, 1, 14, 5).getTime(), now)).toBe("2026-11-01");
  });
});
