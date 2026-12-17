import { describe, expect, test } from "bun:test";
import { EditorView } from "@codemirror/view";
import { chunkPlace, createDiffView, textChunks, type DiffViewOptions } from "./diff.js";

const BEFORE = "one\ntwo\nthree\nfour\nfive\nsix\n";
const AFTER = "one\nTWO\nthree\nfour\nfive\nsix\nseven\n";

function make(before: string, after: string, options: Partial<DiffViewOptions> = {}) {
  const box = () => {
    const el = document.createElement("div");
    document.body.append(el);
    return el;
  };
  const parent = box();
  const beforeParent = box();
  const afterParent = box();
  const view = createDiffView(parent, {
    before: { text: before, exact: true, label: "Before", parent: beforeParent },
    after: { text: after, exact: true, label: "After", parent: afterParent },
    ...options,
  });
  return { view, parent, beforeParent, afterParent };
}

/** Types into an editor as a person would: a change that undo can take back. */
function type(dom: HTMLElement, at: number, insert: string) {
  EditorView.findFromDOM(dom)!.dispatch({ changes: { from: at, insert }, userEvent: "input.type" });
}

/** Undo by its key: the history is the editor's, not the API's. */
function undo(dom: HTMLElement) {
  const content = dom.querySelector(".cm-content")!;
  content.dispatchEvent(
    new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, bubbles: true })
  );
}

describe("textChunks", () => {
  test("whole lines that changed, in order", () => {
    expect(textChunks(BEFORE, AFTER)).toEqual([
      { fromA: 4, toA: 8, fromB: 4, toB: 8 },
      // Added at the end: no lines in Before.
      { fromA: 28, toA: 28, fromB: 28, toB: 34 },
    ]);
    expect(textChunks("same", "same")).toEqual([]);
  });

  test("a carriage return is a character, not a line break", () => {
    const [chunk] = textChunks("a\r\nb\r\n", "a\nb\n");
    expect(chunk).toEqual({ fromA: 0, toA: 6, fromB: 0, toB: 4 });
  });
});

describe("chunkPlace", () => {
  const chunks = textChunks(BEFORE, AFTER);
  test("inside a chunk, between chunks, before and after all", () => {
    expect(chunkPlace(chunks, "a", 0)).toEqual({ inside: -1, after: 0 });
    expect(chunkPlace(chunks, "a", 5)).toEqual({ inside: 0, after: 0 });
    expect(chunkPlace(chunks, "b", 7)).toEqual({ inside: 0, after: 0 });
    expect(chunkPlace(chunks, "b", 12)).toEqual({ inside: -1, after: 1 });
    expect(chunkPlace(chunks, "b", 30)).toEqual({ inside: 1, after: 1 });
    expect(chunkPlace(chunks, "a", 28)).toEqual({ inside: 1, after: 1 });
  });
});

describe("createDiffView", () => {
  test("split: both sides in one merge view, with the chunks of the texts", () => {
    const { view, parent } = make(BEFORE, AFTER);
    expect(parent.querySelectorAll(".cm-editor")).toHaveLength(2);
    expect(view.chunks).toEqual(textChunks(BEFORE, AFTER));
    expect(view.approximate).toBe(false);
    expect(view.before.text).toBe(BEFORE);
    expect(view.after.text).toBe(AFTER);
  });

  test("next and previous go round the chunks from the caret, in both sides", () => {
    const { view } = make(BEFORE, AFTER);
    view.after.select(0);
    expect(view.current()).toBe(-1);
    expect(view.next()).toBe(0);
    expect(view.current()).toBe(0);
    expect(view.before.selection).toEqual({ from: 4, to: 7, head: 7 });
    expect(view.after.selection).toEqual({ from: 4, to: 7, head: 7 });
    expect(view.next()).toBe(1);
    // Wraps round at the end, and at the start going back.
    expect(view.next()).toBe(0);
    expect(view.previous()).toBe(1);
    expect(view.previous()).toBe(0);
    expect(view.previous()).toBe(1);
    // From between changes, previous is the one before the caret.
    view.after.select(12);
    expect(view.previous()).toBe(0);
  });

  test("an edit changes the chunks and says so", async () => {
    let calls = 0;
    const { view } = make(BEFORE, AFTER, { onChunks: () => calls++ });
    await Promise.resolve();
    calls = 0;
    view.after.setText(BEFORE);
    await Promise.resolve();
    expect(view.chunks).toEqual([]);
    expect(calls).toBe(1);
  });

  test("a layout change keeps both texts, their selection and their undo history", () => {
    const { view, parent, beforeParent, afterParent } = make(BEFORE, AFTER);
    type(view.after.dom, 0, "X");
    type(view.before.dom, 0, "Y");
    view.after.select(2);
    view.setLayout("unified");
    expect(parent.querySelector(".cm-editor")).toBeNull();
    expect(afterParent.querySelector(".cm-editor")).not.toBeNull();
    expect(beforeParent.querySelector(".cm-editor")).not.toBeNull();
    expect(view.after.text).toBe("X" + AFTER);
    expect(view.before.text).toBe("Y" + BEFORE);
    expect(view.after.selection.head).toBe(2);
    view.setLayout("plain");
    view.setLayout("split");
    undo(view.after.dom);
    undo(view.before.dom);
    expect(view.after.text).toBe(AFTER);
    expect(view.before.text).toBe(BEFORE);
  });

  test("a layout change keeps a side's tag, and undo still puts back the one before", () => {
    const tags: unknown[] = [];
    const after = document.createElement("div");
    document.body.append(after);
    const { view } = make(BEFORE, AFTER, {
      after: { text: AFTER, exact: true, parent: after, onTag: (t) => tags.push(t) },
    });
    // Only undo and redo report one, even with the merge view's own transactions alongside.
    view.after.setText("other\n", "edit", "other.txt");
    expect(tags).toEqual([]);
    view.setLayout("unified");
    expect(view.after.tag).toBe("other.txt");
    undo(view.after.dom);
    expect([view.after.text, view.after.tag, tags]).toEqual([AFTER, null, [null]]);
  });

  test("unified: After shows Before's removed lines, and Before's edits re-compare", async () => {
    const { view, afterParent } = make(BEFORE, AFTER, { layout: "unified" });
    expect([...afterParent.querySelectorAll(".cm-deletedLine")].map((l) => l.textContent)).toEqual([
      "two",
    ]);
    expect(view.chunks).toEqual(textChunks(BEFORE, AFTER));
    view.before.setText("one\nTWO\nthree\nfour\nfive\nsix\nseven\n");
    expect(view.chunks).toEqual([]);
  });

  test("unified keeps a CRLF Before exact", () => {
    const before = "a\r\nb\r\n";
    const { view } = make(before, "a\nb\n", { layout: "unified" });
    expect(view.before.text).toBe(before);
    expect(view.chunks).toEqual(textChunks(before, "a\nb\n"));
  });

  test("plain: two editors without the merge extensions", () => {
    const { view, parent, beforeParent, afterParent } = make(BEFORE, AFTER, { layout: "plain" });
    expect(parent.children).toHaveLength(0);
    for (const box of [beforeParent, afterParent]) {
      expect(box.querySelector(".cm-merge-a, .cm-merge-b, .cm-changeGutter")).toBeNull();
    }
    expect(view.chunks).toEqual([]);
    expect(view.next()).toBe(-1);
  });

  test("settings changed on an editor survive a layout change", () => {
    const { view } = make(BEFORE, AFTER);
    view.after.setLineWrapping(true);
    view.setLayout("unified");
    expect(view.after.dom.querySelector(".cm-content")!.classList).toContain("cm-lineWrapping");
  });

  test("fold unchanged hides long unchanged stretches behind bars that Tab reaches", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    const after = [...lines];
    after[15] = "changed";
    const { view, parent } = make(lines.join("\n"), after.join("\n"), { foldUnchanged: true });
    const bars = () => [...parent.querySelectorAll<HTMLElement>(".cm-collapsedLines")];
    // Before and after the change, on each side.
    expect(bars()).toHaveLength(4);
    view.setFoldUnchanged(false);
    expect(bars()).toHaveLength(0);
  });
});
