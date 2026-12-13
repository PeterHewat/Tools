import { describe, expect, test } from "bun:test";
import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { createEditor, type Editor } from "./index.js";
import { markdownLanguage, parseMarkdown, type MdNode } from "./markdown.js";

/** Every node of a tree, depth first. */
const all = (node: MdNode): MdNode[] => [node, ...node.children.flatMap(all)];
const find = (node: MdNode, type: string) => all(node).find((n) => n.type === type);
const types = (node: MdNode) => node.children.map((n) => n.type);

describe("parseMarkdown", () => {
  test("headings and task lists", () => {
    const tree = parseMarkdown("# A\n\n- [ ] t\n");
    expect(tree.type).toBe("Document");
    expect(tree.from).toBe(0);
    expect(types(tree)).toEqual(["ATXHeading1", "BulletList"]);
    const task = find(tree.children[1], "Task");
    expect(task).toBeDefined();
    expect(find(task!, "TaskMarker")).toMatchObject({ from: 7, to: 10 });
  });

  test("the GitHub additions", () => {
    expect(find(parseMarkdown("| a |\n| - |\n| b |\n"), "Table")).toBeDefined();
    expect(find(parseMarkdown("~~x~~"), "Strikethrough")).toMatchObject({ from: 0, to: 5 });
    const text = "see www.example.com.";
    const url = find(parseMarkdown(text), "URL")!;
    expect(text.slice(url.from, url.to)).toBe("www.example.com");
  });

  test("front matter at the start, closed by ---", () => {
    const text = "---\ntitle: x\n---\n# H";
    const tree = parseMarkdown(text);
    expect(types(tree)).toEqual(["FrontMatter", "ATXHeading1"]);
    expect(tree.children[0]).toEqual({
      type: "FrontMatter",
      from: 0,
      to: 16,
      children: [
        { type: "FrontMatterMark", from: 0, to: 3, children: [] },
        { type: "FrontMatterContent", from: 4, to: 12, children: [] },
        { type: "FrontMatterMark", from: 13, to: 16, children: [] },
      ],
    });
  });

  test("front matter markers may end in spaces and tabs, and the content may be empty", () => {
    const tree = parseMarkdown("--- \t\n---  \ntext");
    expect(types(tree)).toEqual(["FrontMatter", "Paragraph"]);
    expect(tree.children[0]).toMatchObject({ from: 0, to: 11 });
    expect(tree.children[0].children.map((n) => [n.type, n.from, n.to])).toEqual([
      ["FrontMatterMark", 0, 5],
      ["FrontMatterContent", 6, 6],
      ["FrontMatterMark", 6, 11],
    ]);
  });

  test("not front matter: unclosed, closed by ..., not at the start, or indented", () => {
    for (const text of [
      "---\ntitle: x\n...\n",
      "---\ntitle: x\n",
      "x\n---\n",
      "\n---\na\n---\n",
      " ---\na\n---\n",
      "---\na\n ---\n",
      "----\na\n----\n",
    ])
      expect(find(parseMarkdown(text), "FrontMatter")).toBeUndefined();
  });

  test("Markdown inside front matter is not parsed", () => {
    const tree = parseMarkdown("---\n# not a heading\n- nor a list\n---\n");
    expect(types(tree)).toEqual(["FrontMatter"]);
    expect(find(tree, "ATXHeading1")).toBeUndefined();
  });

  test("returns plain objects", () => {
    const tree = parseMarkdown("---\na: 1\n---\n# A *b* `c`\n\n> q\n\n1. x\n");
    expect(JSON.parse(JSON.stringify(tree))).toEqual(tree);
    expect(Object.getPrototypeOf(tree)).toBe(Object.prototype);
  });

  test("deep nesting does not overflow the stack", () => {
    const tree = parseMarkdown(">".repeat(5000) + " x\n");
    expect(all(tree).length).toBeGreaterThan(5000);
  });
});

const make = (text: string, at = text.length, to = at): Editor => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const ed = createEditor(parent, { text, language: markdownLanguage });
  ed.select(at, to, { scroll: false });
  return ed;
};

/** Presses a key in the editor as a person would. */
function press(ed: Editor, key: string, mod = false) {
  ed.dom.querySelector(".cm-content")!.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      code: key.length === 1 ? "Key" + key.toUpperCase() : key,
      ctrlKey: mod,
      bubbles: true,
      cancelable: true,
    })
  );
}

describe("Markdown keys", () => {
  test("Enter continues lists", () => {
    const bullet = make("- a");
    press(bullet, "Enter");
    expect(bullet.text).toBe("- a\n- ");
    expect(bullet.selection.head).toBe(6);

    const ordered = make("1. a");
    press(ordered, "Enter");
    expect(ordered.text).toBe("1. a\n2. ");

    const task = make("- [ ] a");
    press(task, "Enter");
    expect(task.text).toBe("- [ ] a\n- [ ] ");

    const quote = make("> a");
    press(quote, "Enter");
    expect(quote.text).toBe("> a\n> ");
  });

  test("Enter on an empty item ends the list", () => {
    const ed = make("- a\n- b\n- ");
    press(ed, "Enter");
    expect(ed.text).toBe("- a\n- b\n");

    const only = make("- ");
    press(only, "Enter");
    expect(only.text).toBe("");

    // An empty second item ends a tight list too, rather than making it loose.
    for (const [text, ended] of [
      ["- a\n- ", "- a\n"],
      ["1. a\n2. ", "1. a\n"],
      ["- [ ] a\n- [ ] ", "- [ ] a\n"],
    ]) {
      const second = make(text);
      press(second, "Enter");
      expect(second.text).toBe(ended);
      expect(second.selection.head).toBe(ended.length);
    }
  });

  test("Enter outside markup is a plain new line", () => {
    const ed = make("text");
    press(ed, "Enter");
    expect(ed.text).toBe("text\n");
  });

  test("Backspace removes list markup", () => {
    const ed = make("- a\n- ");
    press(ed, "Backspace");
    expect(ed.text).toBe("- a\n  ");
  });

  test("Mod-B and Mod-I wrap the selection and unwrap it again", () => {
    const ed = make("x", 0, 1);
    press(ed, "b", true);
    expect(ed.text).toBe("**x**");
    expect(ed.selection).toMatchObject({ from: 2, to: 3 });
    press(ed, "b", true);
    expect(ed.text).toBe("x");
    expect(ed.selection).toMatchObject({ from: 0, to: 1 });

    press(ed, "i", true);
    expect(ed.text).toBe("*x*");
    press(ed, "i", true);
    expect(ed.text).toBe("x");
  });

  test("a selection that includes the markers is unwrapped", () => {
    const ed = make("a **x** b", 2, 7);
    press(ed, "b", true);
    expect(ed.text).toBe("a x b");
    expect(ed.selection).toMatchObject({ from: 2, to: 3 });
  });

  test("an empty selection inserts the pair with the caret between", () => {
    const ed = make("ab", 1);
    press(ed, "b", true);
    expect(ed.text).toBe("a****b");
    expect(ed.selection.head).toBe(3);
    press(ed, "b", true);
    expect(ed.text).toBe("ab");
    expect(ed.selection.head).toBe(1);
  });

  test("italic and bold are told apart", () => {
    // Italic on bold text adds italic; it does not take one star off each side.
    const bold = make("**x**", 2, 3);
    press(bold, "i", true);
    expect(bold.text).toBe("***x***");
    press(bold, "b", true);
    expect(bold.text).toBe("*x*");
    press(bold, "i", true);
    expect(bold.text).toBe("x");
  });

  test("each selection is toggled", () => {
    const ed = make("a b");
    const view = EditorView.findFromDOM(ed.dom)!;
    view.dispatch({
      selection: EditorSelection.create([EditorSelection.range(0, 1), EditorSelection.range(2, 3)]),
    });
    press(ed, "b", true);
    expect(ed.text).toBe("**a** **b**");
  });

  test("the editor's tree follows front matter opened and closed far apart", () => {
    // Incremental parsing reuses what did not change; front matter depends on a line far below.
    const ed = make("---\na: 1\n" + "b\n\n".repeat(300));
    const view = EditorView.findFromDOM(ed.dom)!;
    const top = () => {
      const blocks: [string, number, number][] = [];
      const tree = ensureSyntaxTree(view.state, view.state.doc.length, 5000)!;
      for (let n = tree.topNode.firstChild; n; n = n.nextSibling)
        blocks.push([n.name, n.from, n.to]);
      return blocks;
    };
    const fresh = () =>
      parseMarkdown(ed.text).children.map((n): [string, number, number] => [n.type, n.from, n.to]);
    const edit = (from: number, to: number, insert: string) => {
      view.dispatch({ changes: { from, to, insert }, userEvent: "input.type" });
      expect(top()).toEqual(fresh());
    };
    expect(top()).toEqual(fresh());
    expect(top()[0][0]).toBe("HorizontalRule");
    edit(view.state.doc.length, view.state.doc.length, "---\n"); // closed at the end
    expect(top()[0]).toEqual(["FrontMatter", 0, ed.text.length - 1]);
    edit(4, 4, "---\n"); // closed earlier
    expect(top()[0]).toEqual(["FrontMatter", 0, 7]);
    edit(4, 8, ""); // that closer gone again
    expect(top()[0][0]).toBe("FrontMatter");
    edit(ed.text.length - 4, ed.text.length, ""); // unclosed
    expect(top()[0][0]).toBe("HorizontalRule");
    edit(ed.text.length, ed.text.length, "---"); // closed, last line without a break
    expect(top()[0][0]).toBe("FrontMatter");
    edit(3, 3, "x"); // the opener is no longer ---
    expect(top()[0][0]).not.toBe("FrontMatter");
  });
});
