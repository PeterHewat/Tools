import { describe, expect, test } from "bun:test";
import { createEditor, type EditorOptions } from "./index.js";
import { closeBracketsData } from "./editor.js";

const make = (text: string, options: EditorOptions = {}) => {
  const parent = document.createElement("div");
  document.body.append(parent);
  return createEditor(parent, { text, language: "json", ...options });
};

/** Ctrl and a key, as a person presses it in the text. */
function key(dom: HTMLElement, k: string) {
  dom.querySelector(".cm-content")!.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: k,
      code: `Key${k.toUpperCase()}`,
      ctrlKey: true,
      bubbles: true,
    })
  );
}

const DOC = '{\n  "a": [\n    1,\n    2\n  ],\n  "b": {\n    "c": true\n  }\n}';

describe("createEditor", () => {
  test("decoder and encoder modes can change editability without losing the document", () => {
    const ed = make('{"a":1}');
    ed.setReadOnly(true);
    expect(ed.dom.querySelector(".cm-content")?.getAttribute("aria-readonly")).toBe("true");
    ed.setReadOnly(false);
    expect(ed.dom.querySelector(".cm-content")?.getAttribute("aria-readonly")).toBeNull();
    expect(ed.text).toBe('{"a":1}');
  });
  test("the text is in the tab order, so a scrolling editor can be reached from the keyboard", () => {
    expect(make("abc").dom.querySelector(".cm-content")?.getAttribute("tabindex")).toBe("0");
  });
  test("holds and replaces the text", () => {
    const ed = make("abc");
    expect(ed.text).toBe("abc");
    ed.setText("abXc");
    expect(ed.text).toBe("abXc");
    expect(ed.lineCount).toBe(1);
  });

  test("setText reports a change from code, not from the user", () => {
    const seen: boolean[] = [];
    const ed = make("abc", { onChange: (user) => seen.push(user) });
    ed.setText("abcd");
    expect(seen).toEqual([false]);
  });

  test("undo and redo put back the tag an edit set, and say so", () => {
    const tags: unknown[] = [];
    const ed = make("abc", { tag: "a.json", onTag: (t) => tags.push(t) });
    expect(ed.tag).toBe("a.json");
    ed.setText("xyz", "edit", "b.json");
    // Not for a tag the app set itself.
    expect([ed.tag, tags]).toEqual(["b.json", []]);
    key(ed.dom, "z");
    expect([ed.text, ed.tag, tags]).toEqual(["abc", "a.json", ["a.json"]]);
    key(ed.dom, "y");
    expect([ed.text, ed.tag, tags]).toEqual(["xyz", "b.json", ["a.json", "b.json"]]);
  });

  test("the same text under another tag is a step of its own; no tag leaves it", () => {
    const ed = make("abc", { tag: "a.json" });
    ed.setText("abc", "edit", "b.json");
    ed.setText("abd");
    expect(ed.tag).toBe("b.json");
    key(ed.dom, "z");
    key(ed.dom, "z");
    expect([ed.text, ed.tag]).toEqual(["abc", "a.json"]);
  });

  test("a new text sets the tag with no step to undo", () => {
    const ed = make("abc");
    expect(ed.tag).toBeNull();
    ed.setText("xyz", "new", "b.json");
    key(ed.dom, "z");
    expect([ed.text, ed.tag]).toEqual(["xyz", "b.json"]);
  });

  test("a rewrite keeps the caret where the text did not change", () => {
    const ed = make("hello world");
    ed.select(2);
    ed.setText("hello there world");
    expect(ed.selection.head).toBe(2);
  });

  test("exact text keeps a carriage return and draws invisible characters", () => {
    const ed = make("\ufeffa\r\nb\u0000", { language: null, exact: true });
    expect(ed.text).toBe("\ufeffa\r\nb\u0000");
    expect(ed.lineCount).toBe(2);
    const drawn = [...ed.dom.querySelectorAll(".cm-specialChar")].map((s) => s.textContent);
    expect(drawn).toEqual(["U+FEFF", "\u240d", "\u2400"]);
  });

  test("invisible characters stay marked where they are after a change above them", () => {
    const ed = make("\u200ba\nb\u0000", { language: null, exact: true });
    ed.setText("x\ny\n\u200ba\nb\u0000");
    const lines = [...ed.dom.querySelectorAll(".cm-line")].map((line) => line.textContent);
    expect(lines).toEqual(["x", "y", "U+200Ba", "b\u2400"]);
  });

  test("a text with CRLF line ends follows another without adding lines", () => {
    const ed = make("a\r\nb\r\nc", { language: null });
    ed.setText("a\r\nB\r\nc\r\n", "sync");
    expect(ed.text).toBe("a\nB\nc\n");
  });

  test("position and line are 1-based", () => {
    const ed = make(DOC);
    const at = DOC.indexOf('"c"');
    expect(ed.position(at)).toEqual({ line: 7, column: 5 });
    expect(ed.line(7)).toBe('    "c": true');
  });

  test("foldAll leaves the root open, and select unfolds what hides the selection", () => {
    const ed = make(DOC);
    ed.foldAll();
    const folded = () => ed.dom.querySelectorAll(".cm-foldPlaceholder").length;
    expect(folded()).toBe(2);
    const at = DOC.indexOf('"c"');
    ed.select(at, at + 3, { scroll: false });
    expect(folded()).toBe(1);
    ed.unfoldAll();
    expect(folded()).toBe(0);
  });

  test("canFold and hasFolds say whether Fold all and Unfold all have anything to do", () => {
    const ed = make(DOC);
    expect([ed.canFold, ed.hasFolds]).toEqual([true, false]);
    ed.foldAll();
    expect([ed.canFold, ed.hasFolds]).toEqual([false, true]);
    ed.unfoldAll();
    expect([ed.canFold, ed.hasFolds]).toEqual([true, false]);
    // Only the value that holds the document spans lines: nothing Fold all would fold.
    expect(make('{\n  "a": [1, 2]\n}').canFold).toBe(false);
    expect(make("").canFold).toBe(false);
    // A brace inside a comment bends the JSON grammar's tree; the array still folds.
    expect(make('{\n  /* see {x} */\n  "a": [\n    1\n  ]\n}').canFold).toBe(true);
  });

  // happy-dom lays nothing out, so every row is at height 0: line 1 is the one it can find.
  test("a pointerdown on a line number selects that line, its line break included", () => {
    const ed = make("one\ntwo\nthree", { language: null });
    const number = [...ed.dom.querySelectorAll(".cm-lineNumbers .cm-gutterElement")].find(
      (e) => e.textContent === "1"
    )!;
    number.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 })
    );
    document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
    expect(ed.selection).toEqual({ from: 0, to: 4, head: 4 });
  });

  test("fold placeholders say what they hold", () => {
    const ed = make(DOC);
    ed.foldAll();
    const labels = [...ed.dom.querySelectorAll(".cm-foldPlaceholder")].map((e) => e.textContent);
    expect(labels).toEqual(["… 2 items", "… 1 key"]);
  });

  test("error marks the line in the gutter", () => {
    const ed = make(DOC);
    ed.setError({ from: DOC.indexOf("true"), message: "nope" });
    const mark = ed.dom.querySelector(".cm-error-mark");
    expect(mark?.textContent).toBe("true");
    expect(mark?.getAttribute("title")).toBe("nope");
    ed.setError(null);
    expect(ed.dom.querySelector(".cm-error-mark")).toBeNull();
  });

  test("notes show after the text without becoming part of it", () => {
    const ed = make('{\n  "a": 1\n}');
    ed.setNotes([
      { at: 10, text: "first" },
      { at: 99, text: "past the end" },
      { at: 10, text: "second", class: "cm-note-warn" },
    ]);
    const shown = [...ed.dom.querySelectorAll(".cm-note")];
    expect(shown.map((note) => note.textContent)).toEqual(["first", "second"]);
    expect(shown[1].classList.contains("cm-note-warn")).toBe(true);
    expect(ed.text).toBe('{\n  "a": 1\n}');
    ed.setNotes([]);
    expect(ed.dom.querySelector(".cm-note")).toBeNull();
  });

  test("marks and line labels", () => {
    const ed = make("one\ntwo\nthree", { language: null });
    ed.setMarks([{ start: 4, end: 7, current: true }]);
    expect(ed.dom.querySelector(".cm-find-current")?.textContent).toBe("two");
    ed.setLineLabels([10, null, 12]);
    const numbers = [...ed.dom.querySelectorAll(".cm-lineNumbers .cm-gutterElement")]
      .map((e) => e.textContent)
      .filter((t) => t !== null);
    expect(numbers).toContain("12");
    expect(numbers).not.toContain("3");
  });

  test("a line lexer colours tokens with t- classes", () => {
    const ed = make('"k": 1', {
      colours: (line) => [
        { kind: "key", text: line.slice(0, 3) },
        { kind: "plain", text: line.slice(3, 5) },
        { kind: "number", text: line.slice(5) },
      ],
    });
    expect(ed.dom.querySelector(".t-key")?.textContent).toBe('"k"');
    expect(ed.dom.querySelector(".t-number")?.textContent).toBe("1");
  });
});

describe("settings changed later", () => {
  test("invisibles draws the no-break and zero-width characters, and leaves U+200D alone", () => {
    const text = "a b c​d‌e⁠f‍g";
    const drawn = (ed: ReturnType<typeof make>) =>
      [...ed.dom.querySelectorAll(".cm-specialChar")].map((s) => s.textContent);
    const ed = make(text, { language: null, exact: true, invisibles: true });
    expect(drawn(ed)).toEqual(["U+00A0", "U+202F", "U+200B", "U+200C", "U+2060"]);
    expect(ed.text).toBe(text);
    // Without it, only what CodeMirror draws anyway.
    expect(drawn(make(text, { language: null, exact: true }))).toEqual(["U+200B"]);
  });

  test("setLineWrapping wraps long lines and stops again", () => {
    const ed = make("x", { language: null });
    const wraps = () => ed.dom.querySelector(".cm-content")!.classList.contains("cm-lineWrapping");
    expect(wraps()).toBe(false);
    ed.setLineWrapping(true);
    expect(wraps()).toBe(true);
    ed.setLineWrapping(false);
    expect(wraps()).toBe(false);
  });

  test("setLanguage gives the text the language's structure, and takes it away", () => {
    const ed = make(DOC, { language: null });
    expect(ed.canFold).toBe(false);
    ed.setLanguage("json");
    expect(ed.canFold).toBe(true);
    ed.setLanguage(null);
    expect(ed.canFold).toBe(false);
    expect(ed.text).toBe(DOC);
  });
});

describe("prose options", () => {
  test("gutter: false leaves out the gutters; the default keeps the numbers", () => {
    expect(make("a\nb").dom.querySelector(".cm-lineNumbers")).not.toBeNull();
    const ed = make("a\nb", { gutter: false });
    expect(ed.dom.querySelector(".cm-gutters")).toBeNull();
    ed.setLineLabels(["x", "y"]);
    expect(ed.dom.querySelector(".cm-gutters")).toBeNull();
  });
  test("closeBracketsData lists the characters closed", () => {
    expect(closeBracketsData("`([")).toEqual({ brackets: ["`", "(", "["] });
  });
  test("topOffset is 0 for a fresh editor", () => {
    expect(make("a\nb\nc").topOffset).toBe(0);
  });
  test("onScroll runs when the scroller scrolls", () => {
    let n = 0;
    const ed = make("a", { onScroll: () => n++ });
    ed.dom.querySelector(".cm-scroller")!.dispatchEvent(new Event("scroll"));
    expect(n).toBe(1);
  });
  test("a custom language is accepted when made and set", () => {
    const ed = make("a", { language: { extension: [] } });
    ed.setLanguage({ extension: [] });
    ed.setLanguage("json");
    expect(ed.text).toBe("a");
  });
});
