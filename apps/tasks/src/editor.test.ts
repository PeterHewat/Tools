import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { expect, test } from "bun:test";
import { createEditor, type Editor, type EditorHooks } from "./editor.js";
import type { Project, Task } from "./types.js";

if (typeof document === "undefined") GlobalRegistrator.register();

const task = (tags: readonly string[] = []): Task => ({
  id: "t",
  title: "Paint",
  note: "",
  doneAt: null,
  after: [],
  tags: [...tags],
});

const projectOf = (tags: readonly string[]): Project => ({
  id: "p",
  name: "Home",
  tasks: [task(tags)],
});

const chips = (editor: Editor): string[] =>
  [...editor.element.querySelectorAll(".tasks-tag-chip .tasks-editor-link-name")].map(
    (node) => node.textContent ?? ""
  );

/** Types a new tag and presses Enter, the way the field commits the highlighted suggestion. */
function typeTag(editor: Editor, text: string) {
  const input = editor.element.querySelector(".tasks-tag-input");
  if (!(input instanceof HTMLTextAreaElement)) throw new Error("missing tag field");
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
}

function hooks(setTags: EditorHooks["setTags"]): EditorHooks {
  return {
    save: () => Promise.resolve(true),
    addNextStep() {},
    moveToTop() {},
    remove() {},
    link() {},
    unlink() {},
    addBefore() {},
    addAfter() {},
    setTags,
  };
}

test("two tags added before the first save lands both stay", async () => {
  let project = projectOf([]);
  const pending: Array<() => void> = [];
  let editor!: Editor;
  editor = createEditor(
    task(),
    hooks(
      (_id, tags) =>
        new Promise((resolve) => {
          pending.push(() => {
            project = projectOf(tags);
            editor.update({ project, listed: ["t"] });
            resolve(null);
          });
        })
    )
  );
  document.body.append(editor.element);
  editor.update({ project, listed: ["t"] });

  typeTag(editor, "alpha");
  typeTag(editor, "beta");
  expect(chips(editor)).toEqual(["alpha", "beta"]);
  expect(pending).toHaveLength(2);

  pending[0]!();
  await Promise.resolve();
  // The first save wrote only alpha, and its redraw must not drop beta.
  expect(project.tasks[0]!.tags).toEqual(["alpha"]);
  expect(chips(editor)).toEqual(["alpha", "beta"]);

  pending[1]!();
  await Promise.resolve();
  expect(project.tasks[0]!.tags).toEqual(["alpha", "beta"]);
  expect(chips(editor)).toEqual(["alpha", "beta"]);
  editor.element.remove();
});

test("removing a tag while its save is in flight is what gets stored", async () => {
  let project = projectOf([]);
  const pending: Array<() => void> = [];
  let editor!: Editor;
  editor = createEditor(
    task(),
    hooks(
      (_id, tags) =>
        new Promise((resolve) => {
          pending.push(() => {
            project = projectOf(tags);
            editor.update({ project, listed: ["t"] });
            resolve(null);
          });
        })
    )
  );
  document.body.append(editor.element);
  editor.update({ project, listed: ["t"] });

  typeTag(editor, "alpha");
  editor.element.querySelector<HTMLButtonElement>(".tasks-tag-remove")!.click();
  expect(chips(editor)).toEqual([]);

  pending[0]!();
  await Promise.resolve();
  expect(project.tasks[0]!.tags).toEqual(["alpha"]);
  expect(chips(editor)).toEqual([]);

  pending[1]!();
  await Promise.resolve();
  expect(project.tasks[0]!.tags).toEqual([]);
  expect(chips(editor)).toEqual([]);
  editor.element.remove();
});

test("a tag save that does not land puts the chips back", async () => {
  const project = projectOf(["kept"]);
  const editor = createEditor(
    task(["kept"]),
    hooks(() => Promise.resolve(null))
  );
  document.body.append(editor.element);
  editor.update({ project, listed: ["t"] });

  typeTag(editor, "extra");
  expect(chips(editor)).toEqual(["kept", "extra"]);
  await Promise.resolve();
  expect(chips(editor)).toEqual(["kept"]);
  editor.element.remove();
});

/** A project whose other task already uses `known`, and an editor on a task with none. */
function openWithKnown(known: string): { editor: Editor; input: HTMLTextAreaElement } {
  const project: Project = {
    id: "p",
    name: "Home",
    tasks: [
      task(),
      { id: "other", title: "Wire", note: "", doneAt: null, after: [], tags: [known] },
    ],
  };
  const editor = createEditor(
    task(),
    hooks(() => new Promise(() => {}))
  );
  document.body.append(editor.element);
  editor.update({ project, listed: ["t"] });
  const input = editor.element.querySelector(".tasks-tag-input");
  if (!(input instanceof HTMLTextAreaElement)) throw new Error("missing tag field");
  input.focus();
  return { editor, input };
}

test("Enter after Escape does not add a hidden suggestion", () => {
  const { editor, input } = openWithKnown("electrical");
  const suggest = () => editor.element.querySelector<HTMLElement>(".tasks-tag-suggest");
  expect(suggest()?.hidden).toBe(false);
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(suggest()?.hidden).toBe(true);
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(chips(editor)).toEqual([]);

  input.value = "plumb";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(chips(editor)).toEqual([]);
  editor.element.remove();
});

test("a suggestion press that slides off still keeps the typed tag", () => {
  const { editor, input } = openWithKnown("electrical");
  input.value = "plumbing";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const option = editor.element.querySelector(".tasks-search-option");
  if (!(option instanceof HTMLElement)) throw new Error("missing suggestion");
  option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  input.blur();
  expect(chips(editor)).toEqual(["plumbing"]);
  editor.element.remove();
});

test("a click on a suggestion adds that tag and not the typed text", () => {
  const { editor, input } = openWithKnown("electrical");
  input.value = "elec";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const option = editor.element.querySelector(".tasks-search-option");
  if (!(option instanceof HTMLElement)) throw new Error("missing suggestion");
  option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  option.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(chips(editor)).toEqual(["electrical"]);
  expect(input.value).toBe("");
  editor.element.remove();
});

/** An editor whose saves land or fail as each is settled, and what they were given. */
function openSaving() {
  const saves: { title: string; note: string; settle(ok: boolean): Promise<void> }[] = [];
  const editor = createEditor(task(), {
    ...hooks(() => Promise.resolve()),
    save: (_id, typed) =>
      new Promise((resolve) => {
        saves.push({
          ...typed,
          async settle(ok) {
            resolve(ok);
            await Promise.resolve();
            await Promise.resolve();
          },
        });
      }),
  });
  document.body.append(editor.element);
  editor.update({ project: projectOf([]), listed: ["t"] });
  const [title, note] = editor.element.querySelectorAll("textarea");
  const type = (field: HTMLTextAreaElement, text: string) => {
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  return { editor, saves, title, note, type };
}

test("a title and a note that could not be saved stay in the editor and are tried again", async () => {
  const { editor, saves, title, note, type } = openSaving();
  type(title, "Paint the hall");
  type(note, "Two coats");
  const first = editor.flush();
  expect(saves).toHaveLength(1);
  await saves[0].settle(false);
  expect(await first).toBe(false);

  // A redraw from another change must not put the stored text back.
  editor.update({ project: projectOf([]), listed: ["t"] });
  expect(title.value).toBe("Paint the hall");
  expect(note.value).toBe("Two coats");
  expect(editor.unsaved()?.typed).toEqual({ title: "Paint the hall", note: "Two coats" });

  const second = editor.flush();
  expect(saves[1]).toMatchObject({ title: "Paint the hall", note: "Two coats" });
  await saves[1].settle(true);
  expect(await second).toBe(true);
  expect(editor.unsaved()).toBeNull();
  editor.element.remove();
});

test("what is typed counts as unsaved until its save has landed", async () => {
  const { editor, saves, title, type } = openSaving();
  expect(editor.unsaved()).toBeNull();
  type(title, "Paint it");
  void editor.flush();
  expect(editor.unsaved()?.typed.title).toBe("Paint it");
  // The same text is not sent twice while it is being saved.
  void editor.flush();
  expect(saves).toHaveLength(1);
  await saves[0].settle(true);
  expect(editor.unsaved()).toBeNull();
  editor.element.remove();
});

test("a redraw while a tag or a step is half typed does not take it as finished", () => {
  const linked: string[] = [];
  const added: string[] = [];
  const editor = createEditor(task(), {
    ...hooks(() => Promise.resolve()),
    link: (_id, other) => linked.push(other),
    addBefore: (_id, title) => added.push(title),
  });
  document.body.append(editor.element);
  const other = { ...task(), id: "o", title: "Buy paint" };
  editor.update({ project: { ...projectOf([]), tasks: [task(), other] }, listed: ["t"] });
  const field = (name: string) =>
    editor.element.querySelector<HTMLTextAreaElement>(`[data-focus="edit-${name}"]`)!;
  const redrawWith = (input: HTMLTextAreaElement, text: string) => {
    input.focus();
    input.value = text;
    // Out of the page and back, as the list does with the open row: the browser sends a blur.
    editor.moving(() => {
      input.blur();
      editor.element.remove();
      document.body.append(editor.element);
    });
  };
  redrawWith(field("tag"), "plum");
  expect(chips(editor)).toEqual([]);
  redrawWith(field("needs"), "Buy paint");
  redrawWith(field("needs"), "Buy brushes");
  expect([linked, added]).toEqual([[], []]);
  // Left for real, it is.
  field("needs").focus();
  field("needs").blur();
  expect(added).toEqual(["Buy brushes"]);
  editor.element.remove();
});
