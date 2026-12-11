import { expect, test } from "bun:test";
import { findApp } from "@tools/catalog";
import { DRAWER, isNoteEntry, PHONE, screenFor, shownView, SPLIT } from "./layout.js";

test("styles.css changes layout at the widths layout.ts names", async () => {
  const css = await Bun.file(new URL("../styles.css", import.meta.url)).text();
  const widths = (at: string) =>
    [
      ...new Set(
        [...css.matchAll(new RegExp(`^${at} [^{]*\\{`, "gm"))].flatMap((m) =>
          [...m[0].matchAll(/(\d+)px/g)].map((n) => Number(n[1]))
        )
      ),
    ].sort((a, b) => a - b);
  expect(widths("@media")).toEqual([PHONE, DRAWER]);
  expect(widths("@container note")).toEqual([SPLIT]);
});

test("the header's words go no earlier than the phone layout", () => {
  const compact = findApp("notes")!.compactHeader;
  expect(typeof compact).toBe("number");
  expect(compact as number).toBeGreaterThanOrEqual(PHONE - 1);
});

test("the view shown: the phone's own, and Split as Edit without room", () => {
  const base = { view: "split", phoneView: "preview", splitRoom: true } as const;
  expect(shownView({ ...base, layout: "wide" })).toBe("split");
  expect(shownView({ ...base, layout: "drawer", splitRoom: false })).toBe("edit");
  expect(shownView({ ...base, layout: "wide", view: "preview", splitRoom: false })).toBe("preview");
  expect(shownView({ ...base, layout: "phone" })).toBe("preview");
  expect(shownView({ ...base, layout: "phone", phoneView: "edit" })).toBe("edit");
});

test("a history entry shows the note it names, only while that note is open", () => {
  expect(isNoteEntry({ notesNote: "a" })).toBe(true);
  expect(isNoteEntry(null)).toBe(false);
  expect(isNoteEntry({ other: 1 })).toBe(false);
  expect(screenFor({ notesNote: "a" }, "a")).toBe("note");
  expect(screenFor({ notesNote: "a" }, "b")).toBe("list");
  expect(screenFor({ notesNote: null }, null)).toBe("list");
  expect(screenFor(null, "a")).toBe("list");
  expect(screenFor("a", "a")).toBe("list");
});
