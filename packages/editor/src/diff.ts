/**
 * Two texts compared: `@codemirror/merge` behind `createDiffView`, reached as
 * `@tools/editor/diff` so apps that do not compare never bundle the merge package (ADR 003).
 *
 * The two sides are Before (CodeMirror's "a") and After ("b"), each an `Editor` with the API of
 * `createEditor`, made from the same extension list (`editorExtensions`). Three layouts:
 *
 * - "split": Before and After side by side in one scrolling `MergeView`, aligned, both editable;
 * - "unified": After in its own editor with Before's removed lines shown between its lines, and
 *   Before in a plain editor of its own, whose edits re-compare as they land;
 * - "plain": two plain editors, no comparison (an app comparing in its own way, such as Diff's
 *   JSON mode).
 *
 * A layout change makes the views again and carries each side's text, selection, undo history
 * and settings across, so `before` and `after` stay the same objects throughout. Marks,
 * highlights, notes and errors are not carried: the app sets them again for the new layout.
 */
import {
  Chunk,
  getChunks,
  MergeView,
  originalDocChangeEffect,
  unifiedMergeView,
  type DiffConfig,
} from "@codemirror/merge";
import {
  EditorSelection,
  EditorState,
  Prec,
  Text,
  type Compartment,
  type Extension,
} from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import {
  editorExtensions,
  editorSlots,
  historyOf,
  wrapView,
  type Editor,
  type EditorOptions,
  type EditorSlots,
} from "./editor.js";

export type DiffLayout = "split" | "unified" | "plain";

/**
 * A changed stretch of lines, as offsets into each text. Each side runs from the start of its
 * first line to the start of the line after its last, which may be one past the end of the
 * text; a side with no lines in the change has `from` = `to`.
 */
export interface DiffChunk {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
}

export interface DiffSideOptions extends EditorOptions {
  /** Where this side's editor goes in the unified and plain layouts. */
  parent: HTMLElement;
}

export interface DiffViewOptions {
  before: DiffSideOptions;
  after: DiffSideOptions;
  /** "split" by default. */
  layout?: DiffLayout;
  /** Fold long stretches of unchanged lines; off by default. */
  foldUnchanged?: boolean;
  /** The chunks changed (an edit, a layout change); called at most once a task. */
  onChunks?: () => void;
}

export interface DiffView {
  /** Before's editor: the same object in every layout. */
  readonly before: Editor;
  readonly after: Editor;
  readonly layout: DiffLayout;
  /** The changes, in order; empty in the plain layout. */
  readonly chunks: readonly DiffChunk[];
  /** The texts were too large and different to compare exactly: the chunks are approximate. */
  readonly approximate: boolean;
  setLayout(layout: DiffLayout): void;
  setFoldUnchanged(on: boolean): void;
  /** The chunk the caret of the side last focused is in, or -1 between chunks. */
  current(): number;
  /**
   * Selects the next (or previous) chunk after the caret of the side last focused, in both
   * sides, wrapping round at either end, and scrolls it into view. Its index, or -1 with none.
   */
  next(): number;
  previous(): number;
  /** Selects chunk `index` in both sides and scrolls it into view. */
  select(index: number): void;
}

/** Given explicitly, since a given config replaces the package's own default. */
const DIFF_CONFIG: DiffConfig = { scanLimit: 500, timeout: 1000 };
/** Three lines kept beside each change; a stretch folds once it has at least four more. */
const COLLAPSE = { margin: 3, minSize: 4 };

/** Exact text: only "\n" breaks a line, so a "\r" stays in the text. */
const textOf = (text: string) => Text.of(text.split("\n"));

const plainChunks = (chunks: readonly Chunk[]): DiffChunk[] =>
  chunks.map(({ fromA, toA, fromB, toB }) => ({ fromA, toA, fromB, toB }));

/** The chunks the diff view would show for two texts, with the same settings. */
export function textChunks(before: string, after: string): DiffChunk[] {
  return plainChunks(Chunk.build(textOf(before), textOf(after), DIFF_CONFIG));
}

/** End of a side's last line in a chunk; its start when it has none. */
const endOf = (from: number, to: number) => (to > from ? to - 1 : from);

/**
 * Where `head` (on side `a` or b) is among the chunks: `inside` the chunk it is in, or -1, and
 * `after`, how many chunks end before it.
 */
export function chunkPlace(
  chunks: readonly DiffChunk[],
  side: "a" | "b",
  head: number
): { inside: number; after: number } {
  let after = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const from = side === "a" ? c.fromA : c.fromB;
    const end = side === "a" ? endOf(c.fromA, c.toA) : endOf(c.fromB, c.toB);
    if (head < from) break;
    if (head <= end) return { inside: i, after };
    after = i + 1;
  }
  return { inside: -1, after };
}

/** The bars that fold unchanged lines reached by Tab and opened by Enter or Space. */
const focusableBars: Extension = [
  ViewPlugin.define((view) => {
    // Live, so marking after an update walks only the bars there are, usually none or a few.
    // Bars are drawn by updates of many kinds (the first one after the view is built among
    // them), so every update asks; the key merges the asks of one frame into one.
    const bars = view.dom.getElementsByClassName("cm-collapsedLines");
    const mark = () => {
      for (const bar of bars) {
        if (!bar.hasAttribute("tabindex")) (bar as HTMLElement).tabIndex = 0;
      }
    };
    const measure = { key: bars, read: () => null, write: mark };
    mark();
    return { update: () => view.requestMeasure(measure) };
  }),
  Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        const bar = (event.target as Element | null)?.closest?.(".cm-collapsedLines");
        if (!(bar instanceof HTMLElement)) return false;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          bar.click();
          view.focus();
        }
        // Anything else is the browser's (Tab moves on), not the editor's keys.
        return true;
      },
    })
  ),
];

/**
 * The merge colours from the site's tokens, in both themes: removed in the danger colour, added
 * in the ok colour, the changed characters deeper and in the text colour, and removed lines in
 * the unified view in the text colour and struck through (the package draws none).
 */
const diffTheme = EditorView.theme({
  "&.cm-merge-a .cm-changedLine, .cm-deletedChunk": {
    backgroundColor: "color-mix(in srgb, var(--danger) 10%, transparent)",
  },
  "&.cm-merge-b .cm-changedLine, .cm-inlineChangedLine": {
    backgroundColor: "color-mix(in srgb, var(--ok) 10%, transparent)",
  },
  "&.cm-merge-a .cm-changedText, .cm-deletedChunk .cm-deletedText": {
    background: "color-mix(in srgb, var(--danger) 24%, transparent)",
    borderRadius: "2px",
  },
  "&.cm-merge-b .cm-changedText": {
    background: "color-mix(in srgb, var(--ok) 24%, transparent)",
    borderRadius: "2px",
  },
  "&.cm-merge-b .cm-deletedText": {
    background: "color-mix(in srgb, var(--danger) 24%, transparent)",
  },
  // The syntax colours fall below 4.5:1 on the tints (a number in the light theme, a string in
  // the dark one), so changed characters, and the unified view's removed lines, take the text
  // colour: the tint and the strike-through mark them.
  ".cm-changedText span, .cm-deletedChunk span": { color: "var(--text)" },
  ".cm-deletedChunk": { paddingLeft: "0" },
  ".cm-deletedChunk .cm-deletedLine": { padding: "0 10px" },
  ".cm-deletedChunk .cm-deletedLine del": {
    textDecoration: "line-through",
    textDecorationColor: "color-mix(in srgb, var(--danger) 70%, transparent)",
  },
  ".cm-changeGutter": { width: "3px", paddingLeft: "1px" },
  "&.cm-merge-a .cm-changedLineGutter, .cm-deletedLineGutter": {
    background: "var(--danger)",
  },
  "&.cm-merge-b .cm-changedLineGutter": { background: "var(--ok)" },
  ".cm-collapsedLines": {
    padding: "3px 10px",
    borderBlock: "1px solid var(--border)",
    background: "var(--panel-2)",
    color: "var(--muted)",
    fontFamily: "system-ui, sans-serif",
    fontSize: "12px",
    cursor: "pointer",
  },
  ".cm-collapsedLines:hover, .cm-collapsedLines:focus-visible": { color: "var(--text)" },
  ".cm-collapsedLines:focus-visible": {
    outline: "2px solid var(--accent)",
    outlineOffset: "-2px",
  },
});

interface Side {
  options: DiffSideOptions;
  slots: EditorSlots;
  view: EditorView;
  editor: Editor;
}

/** Settings an `Editor` changes after it is made, carried into views made again. */
const carried = (slots: EditorSlots): Compartment[] => [
  slots.colours,
  slots.indent,
  slots.gutter,
  slots.readOnly,
  slots.wrap,
];

/** An `Editor` that always acts on the side's current view. */
function sideEditor(current: () => Editor): Editor {
  return new Proxy({} as Editor, {
    get: (_, key) => {
      const editor = current();
      const value = Reflect.get(editor, key) as unknown;
      return typeof value === "function" ? (value as () => unknown).bind(editor) : value;
    },
  });
}

export function createDiffView(parent: HTMLElement, options: DiffViewOptions): DiffView {
  let layout: DiffLayout = options.layout ?? "split";
  let fold = options.foldUnchanged ?? false;
  let merge: MergeView | null = null;
  /** The side whose caret Previous and Next start from. */
  let lastSide: "a" | "b" = "b";

  let chunksPending = false;
  const chunksChanged = () => {
    if (chunksPending || !options.onChunks) return;
    chunksPending = true;
    queueMicrotask(() => {
      chunksPending = false;
      options.onChunks?.();
    });
  };
  const watchChunks = EditorView.updateListener.of((u) => {
    if (getChunks(u.state)?.chunks !== getChunks(u.startState)?.chunks) chunksChanged();
  });

  /** The side's extensions, with the diff view's own: focus kept, chunks watched, bars, theme. */
  const sideExtensions = (
    which: "a" | "b",
    side: { options: DiffSideOptions; slots: EditorSlots },
    text: string,
    history: unknown
  ): Extension[] => [
    editorExtensions(
      {
        ...side.options,
        onFocus: (focused) => {
          if (focused) lastSide = which;
          side.options.onFocus?.(focused);
        },
      },
      side.slots,
      text.length,
      history
    ),
    watchChunks,
    focusableBars,
    diffTheme,
  ];

  const make = (
    which: "a" | "b",
    side: { options: DiffSideOptions; slots: EditorSlots },
    state: EditorState | null
  ): { doc: string; selection: EditorSelection | undefined; extensions: Extension[] } => {
    const doc = state ? state.doc.toString() : (side.options.text ?? "");
    return {
      doc,
      selection: state?.selection,
      extensions: sideExtensions(which, side, doc, state ? historyOf(state) : undefined),
    };
  };

  const sides = {
    a: { options: options.before, slots: editorSlots(options.before) } as Side,
    b: { options: options.after, slots: editorSlots(options.after) } as Side,
  };

  /** Makes the views for the layout, from the states they had (none the first time). */
  const build = (previous: { a: EditorState; b: EditorState } | null) => {
    const a = make("a", sides.a, previous?.a ?? null);
    const b = make("b", sides.b, previous?.b ?? null);
    if (layout === "split") {
      merge = new MergeView({
        a: { doc: a.doc, selection: a.selection, extensions: a.extensions },
        b: { doc: b.doc, selection: b.selection, extensions: b.extensions },
        parent,
        gutter: true,
        highlightChanges: true,
        diffConfig: DIFF_CONFIG,
        ...(fold && { collapseUnchanged: COLLAPSE }),
      });
      sides.a.view = merge.a;
      sides.b.view = merge.b;
    } else {
      merge = null;
      const after = new EditorView({
        parent: sides.b.options.parent,
        state: EditorState.create({
          doc: b.doc,
          selection: b.selection,
          extensions:
            layout === "unified"
              ? [
                  b.extensions,
                  unifiedMergeView({
                    original: textOf(a.doc),
                    mergeControls: false,
                    gutter: true,
                    highlightChanges: true,
                    diffConfig: DIFF_CONFIG,
                    ...(fold && { collapseUnchanged: COLLAPSE }),
                  }),
                ]
              : b.extensions,
        }),
      });
      const before = new EditorView({
        parent: sides.a.options.parent,
        state: EditorState.create({
          doc: a.doc,
          selection: a.selection,
          extensions:
            layout === "unified"
              ? [
                  a.extensions,
                  // Before's edits reach the text After is compared with.
                  EditorView.updateListener.of((u) => {
                    if (u.docChanged && sides.b.view === after) {
                      after.dispatch({ effects: originalDocChangeEffect(after.state, u.changes) });
                    }
                  }),
                ]
              : a.extensions,
        }),
      });
      sides.a.view = before;
      sides.b.view = after;
    }
    for (const key of ["a", "b"] as const) {
      const side = sides[key];
      side.editor = wrapView(side.view, side.slots);
      if (previous) {
        const old = previous[key];
        side.view.dispatch({
          effects: carried(side.slots).map((c) => c.reconfigure(c.get(old) ?? [])),
        });
      }
    }
    chunksChanged();
  };

  const destroy = () => {
    if (merge) merge.destroy();
    else for (const side of [sides.a, sides.b]) side.view.destroy();
  };

  const rebuild = () => {
    const previous = { a: sides.a.view.state, b: sides.b.view.state };
    const focused = sides.a.view.hasFocus ? "a" : sides.b.view.hasFocus ? "b" : null;
    destroy();
    build(previous);
    if (focused) sides[focused].view.focus();
  };

  build(null);

  const currentChunks = (): readonly Chunk[] =>
    getChunks(sides.b.view.state)?.chunks ?? merge?.chunks ?? [];

  const select = (index: number) => {
    const chunk = currentChunks()[index];
    if (!chunk) return;
    const scrolled = lastSide;
    for (const key of ["a", "b"] as const) {
      const view = sides[key].view;
      const from = key === "a" ? chunk.fromA : chunk.fromB;
      const to = key === "a" ? chunk.toA : chunk.toB;
      const range = EditorSelection.range(from, Math.min(endOf(from, to), view.state.doc.length));
      view.dispatch({
        selection: range,
        // In the split layout both sides scroll together: one of them scrolls.
        effects:
          key === scrolled || layout !== "split"
            ? EditorView.scrollIntoView(range, { y: "center" })
            : [],
        userEvent: "select",
      });
    }
  };

  const place = () =>
    chunkPlace(currentChunks(), lastSide, sides[lastSide].view.state.selection.main.head);

  const step = (forward: boolean) => {
    const count = currentChunks().length;
    if (!count) return -1;
    const { inside, after } = place();
    const index =
      inside >= 0
        ? (inside + (forward ? 1 : count - 1)) % count
        : forward
          ? after % count
          : (after + count - 1) % count;
    select(index);
    return index;
  };

  return {
    before: sideEditor(() => sides.a.editor),
    after: sideEditor(() => sides.b.editor),
    get layout() {
      return layout;
    },
    get chunks() {
      return plainChunks(currentChunks());
    },
    get approximate() {
      return currentChunks().some((c) => !c.precise);
    },
    setLayout(next) {
      if (next === layout) return;
      layout = next;
      rebuild();
    },
    setFoldUnchanged(on) {
      if (on === fold) return;
      fold = on;
      if (merge) merge.reconfigure({ collapseUnchanged: on ? COLLAPSE : undefined });
      else if (layout === "unified") rebuild();
    },
    current: () => place().inside,
    next: () => step(true),
    previous: () => step(false),
    select,
  };
}
