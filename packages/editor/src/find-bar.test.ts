import { afterAll, beforeEach, expect, test } from "bun:test";
import type { Mark } from "./editor.js";
import { bindFind } from "./find.js";

const originalBody = document.body.innerHTML;
// Fresh markup for each test: a bar bound before stays bound to its own buttons.
beforeEach(() => {
  document.body.innerHTML = `
  <button id="find-open"></button><div id="findbar" class="hidden">
  <input id="find-input"><span id="find-count"></span>
  <button id="find-case" aria-pressed="false"></button>
  <button id="find-prev"></button><button id="find-next"></button><button id="find-close"></button>
  <div id="replace-row" hidden><input id="replace-input">
  <button id="replace-one"></button><button id="replace-all"></button></div></div>`;
});
afterAll(() => {
  document.body.innerHTML = originalBody;
});

function editor(text = "") {
  return {
    text,
    steps: 0,
    selection: { from: 0, to: 0, head: 0 },
    marks: [] as readonly Mark[],
    select(from: number, to = from): void {
      this.selection = { from, to, head: to };
    },
    setText(next: string): void {
      this.text = next;
      this.steps++;
    },
    setMarks(marks: readonly Mark[]): void {
      this.marks = marks;
    },
    focus(): void {},
  };
}

test("find follows the current view, clears old marks and cancels pending steps when closed", async () => {
  const source = editor();
  const converted = editor();
  let current = { editor: source, text: "apple APPLE", mode: "json" };
  const find = bindFind([source, converted], () => current);
  const input = document.getElementById("find-input") as HTMLInputElement;
  const count = document.getElementById("find-count")!;
  const click = (id: string) => document.getElementById(id)!.click();
  click("find-open");
  input.value = "apple";
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(count.textContent).toBe("1 of 2");
  expect(source.marks).toHaveLength(2);
  click("find-case");
  expect(count.textContent).toBe("1 of 1");

  current = { editor: converted, text: "apple banana", mode: "yaml" };
  find.changed();
  find.refresh();
  find.viewChanged();
  expect(count.textContent).toBe("1 matches");
  expect(source.marks).toHaveLength(0);
  expect(converted.marks).toEqual([{ start: 0, end: 5, current: false }]);
  click("find-next");
  expect(converted.selection.to).toBe(5);
  expect(count.textContent).toBe("1 of 1");

  input.value = "banana";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  click("find-close");
  await Bun.sleep(150);
  expect(source.marks).toHaveLength(0);
  expect(converted.marks).toHaveLength(0);
  expect(converted.selection.to).toBe(5);
});

test("Replace chooses a match first, then replaces it and moves on; All is one step", () => {
  const doc = editor("cat dog cat");
  const find = bindFind([doc], () => ({
    editor: doc,
    text: doc.text,
    mode: "text",
    editable: true,
  }));
  const input = document.getElementById("find-input") as HTMLInputElement;
  const replace = document.getElementById("replace-input") as HTMLInputElement;
  const count = document.getElementById("find-count")!;
  const row = document.getElementById("replace-row")!;
  const click = (id: string) => document.getElementById(id)!.click();
  click("find-open");
  expect(row.hidden).toBe(false);
  input.value = "cat";
  replace.value = "bird";
  // The first press only chooses the match at the caret: nothing is replaced unseen.
  click("replace-one");
  expect([doc.text, doc.selection.from, doc.selection.to]).toEqual(["cat dog cat", 0, 3]);
  click("replace-one");
  expect(doc.text).toBe("bird dog cat");
  // On to the next match, chosen.
  expect([doc.selection.from, doc.selection.to]).toEqual([9, 12]);
  expect(count.textContent).toBe("1 of 1");
  find.changed();
  replace.value = "cow";
  input.value = "o";
  click("replace-all");
  expect(doc.text).toBe("bird dcwg cat".replace("cw", "cow"));
  expect(doc.steps).toBe(2);
  expect(count.textContent).toBe("Replaced 1");
  click("find-close");
});

test("no Replace where the view cannot be edited", () => {
  const doc = editor("a");
  bindFind([doc], () => ({ editor: doc, text: doc.text, mode: "yaml" }));
  document.getElementById("find-open")!.click();
  expect(document.getElementById("replace-row")!.hidden).toBe(true);
  document.getElementById("find-close")!.click();
});
