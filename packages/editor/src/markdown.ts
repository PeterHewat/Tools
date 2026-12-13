/**
 * Markdown, reached as `@tools/editor/markdown` so apps that do not write Markdown never bundle
 * its parser (ADR 003).
 *
 * - `markdownLanguage`, for `createEditor`'s `language`: `@lezer/markdown` with GitHub's
 *   additions (`GFM`: tables, task lists, strikethrough, autolinks) and front matter, coloured
 *   from the site's tokens, with the Markdown keys (emphasis on Mod-B and Mod-I, list and quote
 *   continuation on Enter, markup removed by Backspace).
 * - `parseMarkdown(text)`: the same parser's tree as plain objects, with Lezer's node names, so
 *   an app reads Markdown without importing `@lezer/*`.
 *
 * Front matter is a `---` first line up to the next line that is exactly `---` (both may end in
 * spaces or tabs): a `FrontMatter` node holding a `FrontMatterMark` for each marker line and the
 * `FrontMatterContent` between them, which may be empty. Without its closing line the text is
 * ordinary Markdown.
 *
 * Enter and Backspace are `@codemirror/lang-markdown`'s `insertNewlineContinueMarkupCommand`
 * (with `nonTightLists: false`, so Enter on any empty item ends the list) and
 * `deleteMarkupBackward`, the only parts of that package used: tree-shaking leaves out its HTML,
 * CSS and JavaScript languages (measured in `docs/editor.md`).
 */
import {
  commonmarkLanguage,
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
} from "@codemirror/lang-markdown";
import { HighlightStyle, Language, syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, Prec, type Extension, type StateCommand } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { Parser, TreeFragment, type Input, type PartialParse, type Tree } from "@lezer/common";
import { tags } from "@lezer/highlight";
import { GFM, type BlockContext, type Line, type MarkdownParser } from "@lezer/markdown";
import type { CustomLanguage } from "./editor.js";

/** A node of a Markdown tree: Lezer's node name and its offsets into the text. */
export interface MdNode {
  type: string;
  from: number;
  to: number;
  children: MdNode[];
}

// ---------- Front matter ----------

/** A front matter marker line: `---` and nothing after it but spaces and tabs. */
const MARKER = /^---[ \t]*$/;

/** Read this much of the text at a time when looking for a line. */
const CHUNK = 1 << 16;

/** The lines of `input` from `from` (the start of a line), each with where it starts. */
function* lines(input: Input, from: number): Generator<{ text: string; from: number }> {
  let buffer = "";
  let start = from;
  let pos = from;
  for (;;) {
    const newline = buffer.indexOf("\n", pos - start);
    if (newline < 0 && start + buffer.length < input.length) {
      const end = start + buffer.length;
      buffer = buffer.slice(pos - start) + input.read(end, Math.min(input.length, end + CHUNK));
      start = pos;
      continue;
    }
    const lineEnd = newline < 0 ? input.length : start + newline;
    yield { text: buffer.slice(pos - start, lineEnd - start), from: pos };
    if (newline < 0) return;
    pos = lineEnd + 1;
  }
}

/** Where the text's front matter closes: the start of its closing line, or -1 when it has none. */
function frontMatterClose(input: Input): number {
  let first = true;
  for (const line of lines(input, 0)) {
    if (!MARKER.test(line.text)) {
      if (first) return -1;
    } else if (!first) return line.from;
    first = false;
  }
  return -1;
}

/** The private field `BlockContext` keeps its input in (`@lezer/markdown` is pinned exactly). */
const inputOf = (cx: BlockContext) => (cx as unknown as { input: Input }).input;

/**
 * Front matter, tried on the document's first line only: it needs to know that a closing line
 * follows before it takes any line, so it looks ahead in the input.
 */
const frontMatter = {
  defineNodes: [
    { name: "FrontMatter", block: true },
    { name: "FrontMatterMark", style: tags.processingInstruction },
    { name: "FrontMatterContent", style: tags.meta },
  ],
  parseBlock: [
    {
      name: "FrontMatter",
      before: "HorizontalRule",
      parse(cx: BlockContext, line: Line) {
        if (cx.lineStart !== 0 || line.pos !== 0 || !MARKER.test(line.text)) return false;
        const close = frontMatterClose(inputOf(cx));
        if (close < 0) return false;
        const openEnd = line.text.length;
        while (cx.lineStart < close) cx.nextLine();
        const closeEnd = close + line.text.length;
        cx.addElement(
          cx.elt("FrontMatter", 0, closeEnd, [
            cx.elt("FrontMatterMark", 0, openEnd),
            cx.elt("FrontMatterContent", openEnd + 1, Math.max(openEnd + 1, close - 1)),
            cx.elt("FrontMatterMark", close, closeEnd),
          ])
        );
        cx.nextLine();
        return true;
      },
    },
  ],
};

/**
 * The Markdown parser, keeping front matter whole across incremental parses. Whether the first
 * line opens front matter depends on a line that may be far below it, so a parse never reuses
 * the old tree's first block when the text starts with a marker line, nor anything inside old
 * front matter: both are parsed again, and everything after them is reused as usual.
 */
class FrontMatterParser extends Parser {
  constructor(readonly inner: MarkdownParser) {
    super();
  }

  createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[]
  ): PartialParse {
    return this.inner.createParse(input, keepFrontMatterWhole(input, fragments), ranges);
  }
}

function keepFrontMatterWhole(input: Input, fragments: readonly TreeFragment[]) {
  if (!fragments.length) return fragments;
  const first = lines(input, 0).next().value!;
  const opens = MARKER.test(first.text) ? first.text.length + 1 : 0;
  return fragments.flatMap((f) => {
    let from = Math.max(f.from, opens);
    const old = f.tree.topNode.firstChild;
    if (old?.name === "FrontMatter") from = Math.max(from, old.to - f.offset);
    if (from === f.from) return [f];
    return from < f.to ? [new TreeFragment(from, f.to, f.tree, f.offset, true, f.openEnd)] : [];
  });
}

const parser = new FrontMatterParser(
  (commonmarkLanguage.parser as MarkdownParser).configure([GFM, frontMatter])
);

// ---------- The plain tree ----------

function plainTree(tree: Tree): MdNode {
  const stack: MdNode[] = [];
  let root: MdNode | undefined;
  tree.iterate({
    enter(node) {
      const next: MdNode = { type: node.name, from: node.from, to: node.to, children: [] };
      if (stack.length) stack[stack.length - 1].children.push(next);
      else root = next;
      stack.push(next);
    },
    leave() {
      stack.pop();
    },
  });
  return root!;
}

/** The Markdown tree of a text, as `markdownLanguage` parses it; the root is a `Document`. */
export function parseMarkdown(text: string): MdNode {
  return plainTree(parser.parse(text));
}

// ---------- Keys ----------

/** The length of the run of `*` that `text` starts with (or ends with, `fromEnd`). */
function stars(text: string, fromEnd = false): number {
  let n = 0;
  while (n < text.length && text[fromEnd ? text.length - 1 - n : n] === "*") n++;
  return n;
}

/** Bold is a run of two or more stars on each side, italic an odd run (`*x*`, `***x***`). */
const marked = (run: number, size: number) => (size === 2 ? run >= 2 : run % 2 === 1);

/**
 * Toggles `size` stars around each selection: removed when the selection is already wrapped,
 * with the stars inside it or just outside it, added otherwise. An empty selection gets the
 * pair with the caret between.
 */
const toggleStars =
  (size: 1 | 2): StateCommand =>
  ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const mark = "*".repeat(size);
    const changes = state.changeByRange((range) => {
      const { from, to } = range;
      const text = state.sliceDoc(from, to);
      const lead = stars(text);
      const inner = lead < text.length ? Math.min(lead, stars(text, true)) : 0;
      if (marked(inner, size))
        return {
          changes: [
            { from, to: from + size },
            { from: to - size, to },
          ],
          range: EditorSelection.range(from, to - 2 * size),
        };
      const before = stars(state.sliceDoc(Math.max(0, from - 3), from), true);
      const after = stars(state.sliceDoc(to, to + 3));
      if (marked(Math.min(before, after), size))
        return {
          changes: [
            { from: from - size, to: from },
            { from: to, to: to + size },
          ],
          range: EditorSelection.range(from - size, to - size),
        };
      return {
        changes: [
          { from, insert: mark },
          { from: to, insert: mark },
        ],
        range: EditorSelection.range(from + size, to + size),
      };
    });
    dispatch(state.update(changes, { scrollIntoView: true, userEvent: "input" }));
    return true;
  };

/** A command that never edits a read-only text. */
const writable =
  (command: StateCommand): StateCommand =>
  (target) =>
    !target.state.readOnly && command(target);

const markdownKeys = keymap.of([
  { key: "Mod-b", run: toggleStars(2) },
  { key: "Mod-i", run: toggleStars(1) },
  // Enter on an empty item ends the list, even on a tight list's second item (which
  // lang-markdown would otherwise make loose).
  { key: "Enter", run: writable(insertNewlineContinueMarkupCommand({ nonTightLists: false })) },
  { key: "Backspace", run: writable(deleteMarkupBackward) },
]);

// ---------- Colours ----------

const markdownColours = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.heading, class: "t-heading" },
    { tag: tags.emphasis, class: "t-emphasis" },
    { tag: tags.strong, class: "t-strong" },
    { tag: tags.strikethrough, class: "t-strike" },
    { tag: tags.link, class: "t-link" },
    { tag: tags.url, class: "t-url" },
    { tag: tags.monospace, class: "t-code" },
    { tag: tags.quote, class: "t-quote" },
    {
      tag: [tags.processingInstruction, tags.meta, tags.atom, tags.contentSeparator],
      class: "t-mark",
    },
  ])
);

/** The classes above in the site's tokens; marks come last so they stay muted in a heading or link. */
const markdownTheme = EditorView.theme({
  ".t-heading": { color: "var(--accent)", fontWeight: "700" },
  ".t-emphasis": { fontStyle: "italic" },
  ".t-strong": { fontWeight: "700" },
  ".t-strike": { textDecoration: "line-through" },
  ".t-link": { color: "var(--accent)" },
  ".t-url": { color: "var(--accent)", textDecoration: "underline" },
  ".t-code": { color: "var(--ok)", fontFamily: "var(--mono)" },
  ".t-quote": { color: "var(--muted)", fontStyle: "italic" },
  ".t-mark": { color: "var(--muted)" },
});

// ---------- The language ----------

/**
 * Markdown for `createEditor`. Built on `@codemirror/lang-markdown`'s CommonMark language data,
 * which its Enter and Backspace commands look for. The keys sit below an app's own `keys`.
 */
export const markdownLanguage: CustomLanguage = {
  extension: [
    new Language(commonmarkLanguage.data, parser, [], "markdown").extension,
    markdownColours,
    markdownTheme,
    Prec.high(markdownKeys),
  ] satisfies Extension,
};
