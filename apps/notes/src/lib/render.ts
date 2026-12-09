/**
 * Markdown to a plain node model, for the preview to build with `createElement` and
 * `textContent`. Pure, no DOM.
 *
 * Text only ever becomes text nodes. The only attributes are the ones written here, by tag:
 * `href` comes from `safeHref` and `src` from `imageSource` alone; every other value is fixed
 * or is text the preview sets as an attribute value (a title, an alt, a label), never markup.
 */
import { parseMarkdown, type MdNode } from "@tools/editor/markdown";
import {
  HEADING_PREFIX,
  decodeEntities,
  decodeInline,
  headingSlug,
  imageSource,
  safeHref,
} from "./links.js";

export type Tag =
  | "p"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "ul"
  | "ol"
  | "li"
  | "blockquote"
  | "pre"
  | "code"
  | "em"
  | "strong"
  | "del"
  | "a"
  | "img"
  | "span"
  | "hr"
  | "br"
  | "table"
  | "thead"
  | "tbody"
  | "tr"
  | "th"
  | "td"
  | "input"
  | "div";

export interface ElementNode {
  tag: Tag;
  attrs?: Record<string, string>;
  children?: RNode[];
  /** Where the block starts in the text: on top-level blocks and list items. */
  from?: number;
  /** On a task's checkbox: the offset of its `[` in the text. */
  task?: { at: number };
}

/** A string is a text node. */
export type RNode = ElementNode | string;

export interface Rendered {
  nodes: RNode[];
}

export interface RenderOptions {
  /** Show images from the web (Settings); `data:` images show either way. */
  images: boolean;
}

interface Definition {
  url: string;
  title?: string;
}

interface Context {
  text: string;
  images: boolean;
  refs: Map<string, Definition>;
  slugs: Map<string, number>;
}

/** Inline state: whether the next text starts a line, and whether it is inside a link. */
interface Flow {
  lineStart: boolean;
  inLink: boolean;
}

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;

/** Marks that carry no content of their own. */
const MARKS = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "CodeMark",
  "LinkMark",
  "HeaderMark",
  "ListMark",
  "TaskMarker",
  "TableDelimiter",
]);

export function renderMarkdown(text: string, options: RenderOptions): Rendered {
  const tree = parseMarkdown(text);
  const cx: Context = { text, images: options.images, refs: new Map(), slugs: new Map() };
  collectDefinitions(cx, tree);
  const nodes: RNode[] = [];
  for (const child of tree.children) {
    for (const n of block(cx, child, false)) {
      if (typeof n !== "string") n.from = child.from;
      nodes.push(n);
    }
  }
  return { nodes };
}

// ---------- Helpers ----------

const slice = (cx: Context, n: { from: number; to: number }) => cx.text.slice(n.from, n.to);

/**
 * The first child of a type, starting at `from`. A link's destination, title and label come after
 * its text: GFM writes a `URL` node for an address inside the text too.
 */
const childOf = (n: MdNode, type: string, from = n.from) =>
  n.children.find((c) => c.type === type && c.from >= from);

/** Appends text, joining it to a text node just before it. */
function pushText(out: RNode[], s: string) {
  if (!s) return;
  const last = out.length - 1;
  if (last >= 0 && typeof out[last] === "string") out[last] += s;
  else out.push(s);
}

/** Drops the spaces and line ends a block's content starts and ends with. */
function trimEdges(nodes: RNode[]): RNode[] {
  if (typeof nodes[0] === "string") nodes[0] = nodes[0].replace(/^[ \t\n]+/, "");
  const last = nodes.length - 1;
  if (typeof nodes[last] === "string") nodes[last] = nodes[last].replace(/[ \t\n]+$/, "");
  return nodes.filter((n) => n !== "");
}

/** The text a model shows, as a screen reader or an `alt` reads it. */
function plainText(nodes: RNode[]): string {
  let s = "";
  for (const n of nodes) {
    if (typeof n === "string") s += n;
    else if (n.tag === "br") s += "\n";
    else if (n.tag === "img") s += n.attrs?.alt ?? "";
    else s += plainText(n.children ?? []);
  }
  return s;
}

/** CommonMark's label matching: trimmed, inner whitespace collapsed, case-folded. */
const normalizeLabel = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

/** A link title without its delimiters, escapes and entities decoded. */
const titleOf = (cx: Context, n: MdNode | undefined) =>
  n ? decodeInline(cx.text.slice(n.from + 1, n.to - 1)) : undefined;

/** The destination as the person wrote it, decoded, for the tooltip of a refused link. */
function shownDestination(url: string): string {
  let s = decodeInline(url).trim();
  if (s.startsWith("<") && s.endsWith(">")) s = s.slice(1, -1).trim();
  return s;
}

function collectDefinitions(cx: Context, n: MdNode) {
  if (n.type === "LinkReference") {
    const label = childOf(n, "LinkLabel");
    const url = label && childOf(n, "URL", label.to);
    if (!label || !url) return;
    const key = normalizeLabel(cx.text.slice(label.from + 1, label.to - 1));
    if (key && !cx.refs.has(key)) {
      const title = titleOf(cx, childOf(n, "LinkTitle", url.to));
      cx.refs.set(key, { url: slice(cx, url), title });
    }
    return;
  }
  for (const c of n.children) collectDefinitions(cx, c);
}

// ---------- Blocks ----------

function block(cx: Context, n: MdNode, tight: boolean): RNode[] {
  switch (n.type) {
    case "Paragraph":
      return tight ? inlineContent(cx, n) : [{ tag: "p", children: inlineContent(cx, n) }];
    case "ATXHeading1":
    case "ATXHeading2":
    case "ATXHeading3":
    case "ATXHeading4":
    case "ATXHeading5":
    case "ATXHeading6":
    case "SetextHeading1":
    case "SetextHeading2":
      return [heading(cx, n)];
    case "Blockquote":
      return [{ tag: "blockquote", children: blocks(cx, n.children, false) }];
    case "BulletList":
    case "OrderedList":
      return [list(cx, n)];
    case "FencedCode":
    case "CodeBlock":
      return [code(cx, n)];
    case "HorizontalRule":
      return [{ tag: "hr" }];
    case "HTMLBlock":
    case "ProcessingInstructionBlock":
      return [{ tag: "pre", attrs: { class: "md-html" }, children: textChild(verbatim(cx, n)) }];
    case "FrontMatter": {
      const content = childOf(n, "FrontMatterContent");
      const body = content ? slice(cx, content) : "";
      return [{ tag: "pre", attrs: { class: "md-front-matter" }, children: textChild(body) }];
    }
    case "Table":
      return [table(cx, n)];
    case "CommentBlock":
    case "LinkReference":
    case "QuoteMark":
    case "ListMark":
      return [];
    default:
      // Anything else (a `Task` outside a list, a node a newer parser adds) is shown as text.
      return [{ tag: "p", children: inlineContent(cx, n) }];
  }
}

function blocks(cx: Context, nodes: MdNode[], tight: boolean): RNode[] {
  return nodes.flatMap((c) => block(cx, c, tight));
}

const textChild = (s: string): RNode[] => (s ? [s] : []);

function heading(cx: Context, n: MdNode): ElementNode {
  const level = n.type.slice(-1);
  const children = inlineContent(cx, n);
  const id = HEADING_PREFIX + headingSlug(plainText(children), cx.slugs);
  return { tag: `h${level}` as Tag, attrs: { id }, children };
}

function code(cx: Context, n: MdNode): ElementNode {
  const body = n.children
    .filter((c) => c.type === "CodeText")
    .map((c) => slice(cx, c))
    .join("");
  const info = childOf(n, "CodeInfo");
  const lang = info ? (decodeInline(slice(cx, info)).trim().split(/\s+/)[0] ?? "") : "";
  return {
    tag: "pre",
    ...(lang ? { attrs: { "data-lang": lang } } : {}),
    children: [{ tag: "code", children: textChild(body) }],
  };
}

/**
 * A block's source as text, without the block quote marks and list indentation it sits in:
 * each line after the first loses its `>` marks (and one space after them), then up to as many
 * spaces as the first line's content is indented inside its innermost quote.
 */
function verbatim(cx: Context, n: MdNode): string {
  const { text } = cx;
  const lineStart = text.lastIndexOf("\n", n.from - 1) + 1;
  let prefix = text.slice(lineStart, n.from);
  const quote = prefix.lastIndexOf(">");
  if (quote >= 0) prefix = prefix.slice(quote + 1).replace(/^[ \t]/, "");
  const indent = prefix.length;
  const marks = n.children.filter((c) => c.type === "QuoteMark");
  const lines: string[] = [];
  let at = n.from;
  for (const line of slice(cx, n).split("\n")) {
    const end = at + line.length;
    if (at === n.from) lines.push(line);
    else {
      let cut = 0;
      for (const m of marks) if (m.from >= at && m.to <= end) cut = m.to - at;
      let rest = line.slice(cut);
      if (cut > 0) rest = rest.replace(/^[ \t]/, "");
      let strip = 0;
      while (strip < indent && rest[strip] === " ") strip++;
      lines.push(rest.slice(strip));
    }
    at = end + 1;
  }
  return lines.join("\n");
}

// ---------- Lists ----------

const CONTAINERS = new Set(["BulletList", "OrderedList", "ListItem", "Blockquote"]);

/** Where a block's own content ends: a container's trailing quote marks on blank lines do not count. */
function contentEnd(n: MdNode): number {
  if (!CONTAINERS.has(n.type)) return n.to;
  let end = n.from;
  for (const c of n.children) if (c.type !== "QuoteMark") end = Math.max(end, contentEnd(c));
  return end;
}

/**
 * True when a blank line lies between two blocks: a whole line between the end of the first's
 * content and the start of the second, holding nothing but the quote marks it sits in.
 */
function blankBetween(cx: Context, a: MdNode, b: MdNode): boolean {
  const first = cx.text.indexOf("\n", contentEnd(a));
  if (first < 0 || first >= b.from) return false;
  const second = cx.text.indexOf("\n", first + 1);
  return second >= 0 && second < b.from;
}

/** The blocks of an item: not its marker, nor the quote marks of the lines it spans. */
const itemBlocks = (item: MdNode) =>
  item.children.filter((c) => c.type !== "ListMark" && c.type !== "QuoteMark");

/**
 * CommonMark: a list is loose when a blank line separates two of its items, or two blocks
 * directly inside one of its items. Nested lists decide for themselves.
 */
function isTight(cx: Context, items: MdNode[]): boolean {
  for (let i = 0; i < items.length; i++) {
    if (i > 0 && blankBetween(cx, items[i - 1], items[i])) return false;
    const inner = itemBlocks(items[i]);
    for (let j = 1; j < inner.length; j++)
      if (blankBetween(cx, inner[j - 1], inner[j])) return false;
  }
  return true;
}

function list(cx: Context, n: MdNode): ElementNode {
  const items = n.children.filter((c) => c.type === "ListItem");
  const tight = isTight(cx, items);
  const el: ElementNode = {
    tag: n.type === "OrderedList" ? "ol" : "ul",
    children: items.map((item) => listItem(cx, item, tight)),
  };
  if (n.type === "OrderedList" && items.length) {
    const mark = childOf(items[0], "ListMark");
    const digits = mark ? /^\d+/.exec(slice(cx, mark))?.[0] : undefined;
    const start = digits === undefined ? 1 : Number(digits);
    if (start !== 1) el.attrs = { start: String(start) };
  }
  return el;
}

function listItem(cx: Context, item: MdNode, tight: boolean): ElementNode {
  const children: RNode[] = [];
  for (const c of itemBlocks(item)) {
    if (c.type === "Task") children.push(...task(cx, c));
    else children.push(...block(cx, c, tight));
  }
  return { tag: "li", from: item.from, children };
}

/** A task's checkbox, then its text: the checkbox comes first in the item, tight or loose. */
function task(cx: Context, n: MdNode): RNode[] {
  const marker = childOf(n, "TaskMarker");
  const content = inlineContent(cx, n);
  if (!marker) return content;
  // `[ ]` with two spaces after it would start the text with a line break.
  while (typeof content[0] !== "string" && content[0]?.tag === "br") content.shift();
  if (typeof content[0] === "string") content[0] = content[0].replace(/^[ \t\n]+/, "");
  if (content[0] === "") content.shift();
  const label = plainText(content).split("\n")[0].trim() || "Task";
  const attrs: Record<string, string> = { type: "checkbox", "aria-label": label };
  if (/[xX]/.test(cx.text[marker.from + 1])) attrs.checked = "";
  return [{ tag: "input", attrs, task: { at: marker.from } }, ...content];
}

// ---------- Tables ----------

type Align = "left" | "center" | "right" | null;

function alignments(row: string): Align[] {
  let s = row.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((cell) => {
    const c = cell.trim();
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : null;
  });
}

/** A row's cells, empty ones included (the parser writes no node for an empty cell). */
function rowCells(row: MdNode): (MdNode | null)[] {
  const cells: (MdNode | null)[] = [];
  let current: MdNode | null = null;
  let open = false; // a delimiter has been passed, so the text after it is a cell
  for (const c of row.children) {
    if (c.type === "TableDelimiter") {
      if (open || current) cells.push(current);
      current = null;
      open = true;
    } else if (c.type === "TableCell") current = c;
  }
  if (current) cells.push(current);
  return cells;
}

function table(cx: Context, n: MdNode): ElementNode {
  const header = childOf(n, "TableHeader");
  const delimiter = n.children.find((c) => c.type === "TableDelimiter");
  const aligns = delimiter ? alignments(slice(cx, delimiter)) : [];
  const head = header ? rowCells(header) : [];
  const width = head.length;
  const row = (r: (MdNode | null)[], tag: "th" | "td"): ElementNode => {
    const cells: RNode[] = [];
    for (let i = 0; i < width; i++) {
      const cell = r[i];
      const el: ElementNode = { tag, children: cell ? inlineContent(cx, cell) : [] };
      if (aligns[i]) el.attrs = { class: `md-align-${aligns[i]}` };
      cells.push(el);
    }
    return { tag: "tr", children: cells };
  };
  const children: RNode[] = [{ tag: "thead", children: [row(head, "th")] }];
  const body = n.children.filter((c) => c.type === "TableRow").map((r) => row(rowCells(r), "td"));
  if (body.length) children.push({ tag: "tbody", children: body });
  return { tag: "table", children };
}

// ---------- Inline ----------

/** A leaf block's inline content, with its edges trimmed. */
function inlineContent(cx: Context, n: MdNode): RNode[] {
  const out: RNode[] = [];
  inline(cx, n.from, n.to, n.children, out, { lineStart: true, inLink: false });
  return trimEdges(out);
}

/**
 * The text between `from` and `to` with the inline nodes in it. Between nodes, a line end loses
 * the spaces around it (CommonMark's soft break), and a line loses the indentation and quote
 * marks of the blocks it sits in.
 */
function inline(cx: Context, from: number, to: number, nodes: MdNode[], out: RNode[], flow: Flow) {
  let pos = from;
  for (const n of nodes) {
    if (n.from < pos || n.to > to) continue;
    gap(cx, pos, n.from, out, flow);
    pos = n.to;
    node(cx, n, out, flow);
  }
  gap(cx, pos, to, out, flow);
}

function gap(cx: Context, from: number, to: number, out: RNode[], flow: Flow) {
  if (from >= to) return;
  let s = cx.text.slice(from, to).replace(/[ \t]*\n[ \t]*/g, "\n");
  if (flow.lineStart) s = s.replace(/^[ \t]+/, "");
  if (!s) return;
  pushText(out, s);
  flow.lineStart = s.endsWith("\n");
}

function node(cx: Context, n: MdNode, out: RNode[], flow: Flow) {
  if (MARKS.has(n.type)) return;
  switch (n.type) {
    case "QuoteMark":
      flow.lineStart = true;
      return;
    case "HardBreak":
      out.push({ tag: "br" });
      flow.lineStart = true;
      return;
    case "Escape":
      pushText(out, cx.text.slice(n.from + 1, n.to));
      break;
    case "Entity":
      pushText(out, decodeEntities(slice(cx, n)));
      break;
    case "Emphasis":
    case "StrongEmphasis":
    case "Strikethrough": {
      const tag = n.type === "Emphasis" ? "em" : n.type === "StrongEmphasis" ? "strong" : "del";
      const children: RNode[] = [];
      inline(cx, n.from, n.to, n.children, children, flow);
      out.push({ tag, children });
      break;
    }
    case "InlineCode":
      out.push({ tag: "code", children: textChild(codeSpan(cx, n)) });
      break;
    case "Link":
    case "Image":
      link(cx, n, out, flow);
      break;
    case "Autolink":
    case "URL": {
      const url = n.type === "URL" ? n : childOf(n, "URL");
      if (!url) break;
      // An address inside a link's text is that link's text, not a second link.
      if (flow.inLink) pushText(out, slice(cx, url));
      else out.push(autolink(slice(cx, url), n.type === "URL"));
      break;
    }
    case "HTMLTag":
    case "ProcessingInstruction":
      out.push({ tag: "span", attrs: { class: "md-html" }, children: [slice(cx, n)] });
      break;
    case "Comment":
      return;
    default:
      // A node this renderer does not know shows its text and what it holds.
      inline(cx, n.from, n.to, n.children, out, flow);
      return;
  }
  flow.lineStart = false;
}

/** CommonMark code span: line ends become spaces, and one space each side is dropped. */
function codeSpan(cx: Context, n: MdNode): string {
  const marks = n.children.filter((c) => c.type === "CodeMark");
  if (marks.length < 2) return slice(cx, n);
  const from = marks[0].to;
  const to = marks[marks.length - 1].from;
  let s = "";
  let pos = from;
  let afterQuote = false;
  const piece = (a: number, b: number) => {
    const p = cx.text.slice(a, b);
    s += afterQuote ? p.replace(/^[ \t]+/, "") : p;
  };
  for (const c of n.children) {
    if (c.type !== "QuoteMark" || c.from < from || c.to > to) continue;
    piece(pos, c.from);
    pos = c.to;
    afterQuote = true;
  }
  piece(pos, to);
  s = s.replace(/\n[ \t]*/g, " ");
  if (s.length >= 2 && s.startsWith(" ") && s.endsWith(" ") && /[^ ]/.test(s)) s = s.slice(1, -1);
  return s;
}

/** `<…>` autolinks and GFM's bare ones: one destination, through `safeHref` like any link. */
function autolink(url: string, bare: boolean): ElementNode {
  let destination = url;
  if (!/^[A-Za-z][A-Za-z0-9+.-]{1,31}:/.test(url)) {
    if (url.includes("@")) destination = `mailto:${url}`;
    else if (bare && /^www\./i.test(url)) destination = `http://${url}`;
  }
  return anchor(destination, undefined, [url], false);
}

/**
 * A link, or a refused one: its text with the destination as a tooltip. `refuse` keeps a link
 * out of another link's text, and marks an image whose source can be neither shown nor linked.
 */
function anchor(
  destination: string,
  title: string | undefined,
  children: RNode[],
  refuse: boolean
): ElementNode {
  const href = refuse ? null : safeHref(destination);
  if (href === null) {
    const shown = shownDestination(destination);
    return {
      tag: "span",
      attrs: { class: "md-link-blocked", ...(shown ? { title: shown } : {}) },
      children,
    } satisfies ElementNode;
  }
  const attrs: Record<string, string> = { href };
  if (title) attrs.title = title;
  if (!href.startsWith("#")) Object.assign(attrs, EXTERNAL);
  return { tag: "a", attrs, children } satisfies ElementNode;
}

/** An inline or reference link or image. An unresolved reference is shown as its text. */
function link(cx: Context, n: MdNode, out: RNode[], flow: Flow) {
  const open = n.children[0];
  const close = n.children.find((c) => c.type === "LinkMark" && slice(cx, c) === "]");
  if (!open || open.type !== "LinkMark" || !close) {
    inline(cx, n.from, n.to, n.children, out, flow);
    return;
  }
  let target: Definition | undefined;
  const paren = n.children.find(
    (c) => c.type === "LinkMark" && c.from >= close.to && slice(cx, c) === "("
  );
  if (paren) {
    const url = childOf(n, "URL", paren.to);
    const title = titleOf(cx, childOf(n, "LinkTitle", paren.to));
    target = { url: url ? slice(cx, url) : "", title };
  } else {
    const label = childOf(n, "LinkLabel", close.to);
    const raw =
      label && label.to - label.from > 2
        ? cx.text.slice(label.from + 1, label.to - 1)
        : cx.text.slice(open.to, close.from);
    const key = normalizeLabel(raw);
    target = key ? cx.refs.get(key) : undefined;
  }

  const image = n.type === "Image";
  const inner = n.children.filter((c) => c.from >= open.to && c.to <= close.from);
  const content: RNode[] = [];
  const inLink = flow.inLink || (target !== undefined && !image);
  inline(cx, open.to, close.from, inner, content, { lineStart: false, inLink });

  if (!target) {
    pushText(out, slice(cx, open));
    for (const c of content) {
      if (typeof c === "string") pushText(out, c);
      else out.push(c);
    }
    pushText(out, decodeInline(cx.text.slice(close.from, n.to)));
    return;
  }
  if (image) out.push(imageNode(cx, target, plainText(content), flow));
  else out.push(anchor(target.url, target.title, content, flow.inLink));
}

function imageNode(cx: Context, target: Definition, alt: string, flow: Flow): ElementNode {
  const source = imageSource(target.url, cx.images);
  switch (source.kind) {
    case "inline":
    case "web": {
      const attrs: Record<string, string> = {
        src: source.src,
        alt,
        loading: "lazy",
        referrerpolicy: "no-referrer",
      };
      if (target.title) attrs.title = target.title;
      return { tag: "img", attrs };
    }
    case "blocked": {
      const label = alt ? `${alt} · ${source.host}` : source.host;
      // The destination as written: `source.href` is already decoded once.
      const href = flow.inLink ? null : safeHref(target.url);
      if (href === null)
        return { tag: "span", attrs: { class: "md-image-off" }, children: [label] };
      return { tag: "a", attrs: { class: "md-image-off", href, ...EXTERNAL }, children: [label] };
    }
    case "none":
      return anchor(target.url, undefined, textChild(alt), true);
  }
}
