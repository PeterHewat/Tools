/**
 * The editor itself: the extensions every editor is made of (`editorExtensions`), and the
 * `Editor` API over a view made from them (`wrapView`). `createEditor` puts the two together;
 * the diff view (`diff.ts`) builds its views from the same list. Apps reach this through
 * `index.ts` and `diff.ts`, never directly.
 *
 * Offsets are UTF-16 offsets into the text, as `String` counts them; lines are 1-based.
 * Files dropped on the editor are left to the app (`onFileDrop` from `@tools/ui` on `dom`).
 */
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyField,
  historyKeymap,
  indentLess,
  indentMore,
  invertedEffects,
  isolateHistory,
} from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import {
  bracketMatching,
  codeFolding,
  ensureSyntaxTree,
  foldedRanges,
  foldEffect,
  foldGutter,
  foldKeymap,
  foldNodeProp,
  indentOnInput,
  indentUnit,
  syntaxTree,
  unfoldAll,
  unfoldEffect,
} from "@codemirror/language";
import { gotoLine, highlightSelectionMatches, selectNextOccurrence } from "@codemirror/search";
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  Transaction,
  type Extension,
  type StateCommand,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  WidgetType,
  drawSelection,
  dropCursor,
  gutterLineClass,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderText,
  rectangularSelection,
  type BlockInfo,
  type DecorationSet,
  type KeyBinding,
} from "@codemirror/view";
import { iconSvg } from "@tools/ui";
import { lexerColours, type BlockComment, type LineLexer } from "./colour.js";
import { expandExtension, expandSelection, shrinkSelection } from "./expand.js";
import { foldSummary } from "./fold-summary.js";
import { selectLinesFromGutter } from "./line-select.js";
import { specialChars } from "./special-chars.js";
import { minimalChange } from "./text-diff.js";
import { lineDirection, siteTheme, syntaxColours } from "./theme.js";

export type { BlockComment, LineLexer, Token } from "./colour.js";

/** Structure: folding, bracket matching and indentation follow the language's syntax. */
export type Language = "json" | "xml" | CustomLanguage | null;

/** A language an app's subpath supplies (`@tools/editor/markdown`); the extension is opaque to apps. */
export interface CustomLanguage {
  readonly extension: unknown;
}

/** How text is coloured: an app's line lexer, the language's own syntax colours, or not at all. */
export type Colours =
  LineLexer | { lexer: LineLexer; blockComment?: BlockComment } | "syntax" | null;

/** A stretch of text drawn with a class; `line` puts the class on each whole line it touches. */
export interface Highlight {
  from: number;
  to: number;
  class: string;
  line?: boolean;
}

/** A find result; the current one is filled in. */
export interface Mark {
  start: number;
  end: number;
  current?: boolean;
}

/**
 * A remark shown after the text at an offset, such as what a JSON member means. It is not part
 * of the text: never edited, selected or copied with it.
 */
export interface Note {
  at: number;
  text: string;
  /** Added to `cm-note`, as `cm-note-warn` is. */
  class?: string;
}

export interface EditorError {
  /** Where the problem is. */
  from: number;
  /** End of the underline; by default the end of the word or symbol at `from`. */
  to?: number;
  message: string;
}

export interface EditorKey {
  /** CodeMirror's key names: "Mod-Enter", "Shift-Alt-ArrowRight", "F3"… */
  key: string;
  /** True when the key was handled. */
  run: () => boolean;
}

export interface EditorOptions {
  text?: string;
  language?: Language;
  colours?: Colours;
  readOnly?: boolean;
  /** Accessible name of the text. */
  label?: string;
  placeholder?: string;
  lineWrapping?: boolean;
  /** Each line reads in the direction of its own text, for prose in any language. */
  lineDirection?: boolean;
  /** Line numbers, the fold gutter and the active-line gutter (default true); folding by keys stays. */
  gutter?: boolean;
  /** The opening characters closed as typed, e.g. `"\`(["`; CodeMirror's own set by default. Ignored with `exact`. */
  closeBrackets?: string;
  /** The editor's scroller scrolled. */
  onScroll?: () => void;
  /**
   * The text is data, kept exactly as it is: only "\n" breaks a line (a "\r" stays a character),
   * control and invisible characters are drawn as symbols, and brackets are not closed as typed.
   */
  exact?: boolean;
  /**
   * Also draw the invisible characters CodeMirror leaves undrawn: the no-break spaces, the
   * zero-width space and non-joiner, and the word joiner (Diff, where they are differences).
   */
  invisibles?: boolean;
  /** Indent unit: a number of spaces, or a tab. Two spaces by default. */
  indent?: number | "\t";
  /** Extra keys, tried before the editor's own. */
  keys?: readonly EditorKey[];
  /** The text changed; `user` when typed, pasted or undone rather than set with `setText`. */
  onChange?: (user: boolean) => void;
  /**
   * The app's own value that goes with the text, such as the name of the file it came from: set
   * with `setText`, and put back by undo and redo with the step that set it. Null by default.
   */
  tag?: unknown;
  /** Undo or redo put back another `tag`. Called before `onChange` when the text changed too. */
  onTag?: (tag: unknown) => void;
  /** The caret or selection moved (also after a change). */
  onSelection?: () => void;
  onFocus?: (focused: boolean) => void;
  /**
   * What `canFold` and `hasFolds` say may have changed: something was folded or unfolded, the
   * text changed, or more of it was parsed. Called at most once a frame.
   */
  onFolds?: () => void;
}

export interface Editor {
  /** The editor's outermost element, for classes, file drops and layout. */
  readonly dom: HTMLElement;
  readonly text: string;
  readonly lineCount: number;
  /** The main selection, `from` ≤ `to`; `head` is where the caret is. */
  readonly selection: { from: number; to: number; head: number };
  readonly focused: boolean;
  /** The document offset of the line at the top edge of the visible scroller. */
  readonly topOffset: number;
  /**
   * Replaces the text. "edit" (the default) and "sync" change only what differs, so the caret,
   * scroll and folds stay put where the text did not change: an "edit" is one step of undo (a
   * Format, a Fix), a "sync" is not (the text follows something else, as the SVG app's source
   * follows its drawing). "new" replaces all of it, caret at the start, history started again
   * (a file opened). `tag`, unless undefined, becomes the editor's `tag` in the same step: undoing an
   * "edit" puts the one before it back, even when the text was the same.
   */
  setText(text: string, how?: SetTextMode, tag?: unknown): void;
  /** The app's value that goes with the text now (the `tag` option). */
  readonly tag: unknown;
  /**
   * Selects a stretch, unfolding what hides it. `scroll`: "center" (default) brings it to the
   * middle of the view, "top" to the top, "nearest" just into view, false leaves the scroll.
   */
  select(from: number, to?: number, options?: { scroll?: ScrollTo | false; focus?: boolean }): void;
  /** 1-based line and column of an offset. */
  position(offset: number): { line: number; column: number };
  /** Text of a 1-based line. */
  line(line: number): string;
  focus(): void;
  setMarks(marks: readonly Mark[]): void;
  setHighlights(highlights: readonly Highlight[]): void;
  setNotes(notes: readonly Note[]): void;
  setError(error: EditorError | null): void;
  setColours(colours: Colours): void;
  setReadOnly(readOnly: boolean): void;
  /** Structure (folding, brackets, indentation) follows it, and so do colours set to "syntax". */
  setLanguage(language: Language): void;
  setLineWrapping(on: boolean): void;
  setIndent(indent: number | "\t"): void;
  /** Numbers the gutter from elsewhere, one entry per line (null leaves it blank); null numbers lines. */
  setLineLabels(labels: readonly (number | string | null)[] | null): void;
  /** Folds every object, array or element, except the one holding the whole document. */
  foldAll(): void;
  unfoldAll(): void;
  /** Fold all would fold something: a value over several lines is still open. */
  readonly canFold: boolean;
  /** Something is folded, so Unfold all has something to do. */
  readonly hasFolds: boolean;
  /**
   * Scrolls the editor, and only the editor, to show an offset without moving the selection:
   * the page and any panel holding the editor stay where they are.
   */
  scrollTo(offset: number, where?: ScrollTo): void;
}

export type ScrollTo = "center" | "top" | "nearest";

export type SetTextMode = "edit" | "sync" | "new";

/** Past this many characters, a language's structure is not worth parsing: the text stays plain. */
const MAX_STRUCTURED = 30_000_000;

// ---------- Decorations set from outside: marks, highlights, the error ----------

function decorationField<T>(build: (value: T, state: EditorState) => DecorationSet) {
  const set = StateEffect.define<T>();
  const field = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(deco, tr) {
      for (const e of tr.effects) if (e.is(set)) return build(e.value, tr.state);
      return tr.docChanged ? deco.map(tr.changes) : deco;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return { set, field };
}

const findMark = Decoration.mark({ class: "cm-find" });
const findCurrent = Decoration.mark({ class: "cm-find cm-find-current" });

const marks = decorationField<readonly Mark[]>((list, state) => {
  const builder = new RangeSetBuilder<Decoration>();
  const length = state.doc.length;
  for (const m of list) {
    const from = Math.min(m.start, length);
    const to = Math.min(m.end, length);
    if (from < to) builder.add(from, to, m.current ? findCurrent : findMark);
  }
  return builder.finish();
});

const highlights = decorationField<readonly Highlight[]>((list, state) => {
  const length = state.doc.length;
  const ranges = [];
  for (const h of list) {
    const from = Math.min(h.from, length);
    const to = Math.min(h.to, length);
    if (h.line) {
      const deco = Decoration.line({ class: h.class });
      const last = state.doc.lineAt(to).number;
      for (let n = state.doc.lineAt(from).number; n <= last; n++) {
        ranges.push(deco.range(state.doc.line(n).from));
      }
    } else if (from < to) {
      ranges.push(Decoration.mark({ class: h.class }).range(from, to));
    }
  }
  return Decoration.set(ranges, true);
});

class NoteWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly className: string
  ) {
    super();
  }
  override eq(other: NoteWidget) {
    return other.text === this.text && other.className === this.className;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = this.className ? `cm-note ${this.className}` : "cm-note";
    span.textContent = this.text;
    return span;
  }
}

const notes = decorationField<readonly Note[]>((list, state) =>
  Decoration.set(
    list
      .filter((note) => note.at >= 0 && note.at <= state.doc.length)
      .map((note) =>
        Decoration.widget({
          widget: new NoteWidget(note.text, note.class ?? ""),
          side: 1,
        }).range(note.at)
      ),
    true
  )
);

interface PlacedError {
  from: number;
  to: number;
  message: string;
}

/** An error where there is nothing to underline: the end of a line or of the text. */
class ErrorPoint extends WidgetType {
  constructor(readonly message: string) {
    super();
  }
  override eq(other: ErrorPoint) {
    return other.message === this.message;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-error-mark-empty";
    span.title = this.message;
    span.textContent = "​";
    return span;
  }
}

const errorLine = new (class extends GutterMarker {
  override elementClass = "cm-error-line";
})();

const setErrorEffect = StateEffect.define<PlacedError | null>();
const errorField = StateField.define<PlacedError | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setErrorEffect)) return e.value;
    if (!value || !tr.docChanged) return value;
    return { ...value, from: tr.changes.mapPos(value.from), to: tr.changes.mapPos(value.to, 1) };
  },
  provide: (f) => [
    EditorView.decorations.from(f, (err) => {
      if (!err) return Decoration.none;
      if (err.from < err.to) {
        const mark = Decoration.mark({
          class: "cm-error-mark",
          attributes: { title: err.message },
        });
        return Decoration.set(mark.range(err.from, err.to));
      }
      return Decoration.set(
        Decoration.widget({ widget: new ErrorPoint(err.message), side: 1 }).range(err.from)
      );
    }),
    gutterLineClass.compute([f], (state) => {
      const err = state.field(f);
      const builder = new RangeSetBuilder<GutterMarker>();
      if (err) {
        const start = state.doc.lineAt(Math.min(err.from, state.doc.length)).from;
        builder.add(start, start, errorLine);
      }
      return builder.finish();
    }),
  ],
});

/** End of the word, number or string-ish run at `from`, or one symbol; `from` at a line end. */
function errorEnd(state: EditorState, from: number): number {
  const line = state.doc.lineAt(from);
  const rest = line.text.slice(from - line.from);
  if (!rest) return from;
  const word = /^[\w$.+-]+/.exec(rest);
  return from + (word ? word[0].length : 1);
}

// ---------- Keys ----------

/** Tab: indent the selected lines, or insert one indent unit at the caret. */
const indentOrInsert: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  if (state.selection.ranges.some((r) => !r.empty)) return indentMore({ state, dispatch });
  const unit = state.facet(indentUnit);
  dispatch(
    state.update(state.replaceSelection(unit), { scrollIntoView: true, userEvent: "input" })
  );
  return true;
};

const editorKeys: readonly KeyBinding[] = [
  ...closeBracketsKeymap,
  { key: "Mod-g", run: gotoLine, preventDefault: true },
  { key: "Mod-d", run: selectNextOccurrence, preventDefault: true },
  { key: "Shift-Alt-ArrowRight", run: expandSelection },
  { key: "Shift-Alt-ArrowLeft", run: shrinkSelection },
  ...defaultKeymap,
  ...historyKeymap,
  ...foldKeymap,
  { key: "Tab", run: indentOrInsert, shift: indentLess },
];

// ---------- Folding ----------

type Range = { from: number; to: number };

/** Offsets of the first and last characters that are not white space; null for blank text. */
function contentBounds(doc: Text): [number, number] | null {
  let first = -1;
  let at = 0;
  for (const it = doc.iter(); !it.next().done; at += it.value.length) {
    const k = it.value.search(/\S/);
    if (k >= 0) {
      first = at + k;
      break;
    }
  }
  if (first < 0) return null;
  let end = doc.length;
  for (const it = doc.iter(-1); !it.next().done; end -= it.value.length) {
    const k = it.value.trimEnd().length;
    if (k > 0) return [first, end - it.value.length + k - 1];
  }
  return null;
}

/**
 * Visits what Fold all folds, outermost first, until `visit` returns true: every foldable range
 * over more than one line, except the one that holds the whole document (JSON's outer object,
 * XML's root element), which would fold the text to a single line. Decided by where the ranges
 * are rather than by the tree's shape, which a parse of broken text can bend.
 */
function visitFoldTargets(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  visit: (range: Range) => boolean | void
): void {
  const bounds = contentBounds(state.doc);
  if (!bounds) return;
  const [first, last] = bounds;
  const cursor = tree.cursor();
  for (;;) {
    const fold = cursor.type.prop(foldNodeProp);
    const range = fold?.(cursor.node, state);
    if (
      range &&
      range.to > range.from &&
      !(range.from <= first + 1 && range.to >= last) &&
      state.doc.lineAt(range.from).number !== state.doc.lineAt(range.to).number &&
      visit(range)
    ) {
      return;
    }
    if (cursor.firstChild()) continue;
    while (!cursor.nextSibling()) if (!cursor.parent()) return;
  }
}

const rangeKey = (from: number, to: number) => `${from}:${to}`;

function foldedKeys(state: EditorState): Set<string> {
  const keys = new Set<string>();
  foldedRanges(state).between(0, state.doc.length, (f, t) => void keys.add(rangeKey(f, t)));
  return keys;
}

/** Something Fold all would fold is still open (in the part of the text parsed so far). */
function canFoldMore(state: EditorState): boolean {
  const folded = foldedKeys(state);
  let open = false;
  visitFoldTargets(state, syntaxTree(state), (r) => (open = !folded.has(rangeKey(r.from, r.to))));
  return open;
}

/** Line selection from the fold gutter, except on a fold arrow, which is left to fold. */
function selectOffMarker(view: EditorView, line: BlockInfo, event: Event): boolean {
  if ((event.target as Element | null)?.closest?.(".cm-fold-marker")) return false;
  return selectLinesFromGutter(view, line, event);
}

function markerDom(open: boolean): HTMLElement {
  const span = document.createElement("span");
  span.className = `cm-fold-marker${open ? " open" : ""}`;
  span.title = open ? "Fold" : "Unfold";
  span.append(iconSvg(open ? "chevron-down" : "chevron-right"));
  return span;
}

const codeFoldingOnly: Extension = codeFolding({
  preparePlaceholder: foldSummary,
  placeholderDOM(_view, onclick, prepared: unknown) {
    const span = document.createElement("span");
    span.className = "cm-foldPlaceholder";
    span.textContent = typeof prepared === "string" && prepared ? `… ${prepared}` : "…";
    span.title = "Unfold";
    span.setAttribute("aria-label", "folded code");
    span.onclick = onclick;
    return span;
  },
});

const folding: Extension = [
  codeFoldingOnly,
  foldGutter({
    markerDOM: markerDom,
    // The strip beside the numbers selects lines as they do; a fold arrow still folds.
    domEventHandlers: { pointerdown: selectOffMarker, touchstart: selectOffMarker },
  }),
];

/** The brackets closed as typed, over the language's own data. */
export const closeBracketsData = (chars: string) => ({ brackets: [...chars] });
const closeBracketsLanguageData = (chars: string): Extension =>
  Prec.highest(EditorState.languageData.of(() => [{ closeBrackets: closeBracketsData(chars) }]));

// ---------- The editor ----------

/** Marks transactions made by `setText`, so `onChange` can tell them from typing. */
const fromCode = Annotation.define<boolean>();

/** The `tag` option: set by `setText`, put back by undo and redo. */
const setTag = StateEffect.define<unknown>();
const tagField = StateField.define<unknown>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setTag)) value = e.value;
    return value;
  },
});
/** What undoing a step that set the tag sets it back to; redo inverts that again. */
const tagHistory = invertedEffects.of((tr) =>
  tr.effects.some((e) => e.is(setTag)) ? [setTag.of(tr.startState.field(tagField))] : []
);

/** What carries over into a view made again: its undo history and its tag. */
interface Carried {
  history: unknown;
  tag: unknown;
}

function languageExtension(language: Language, size: number): Extension {
  if (size > MAX_STRUCTURED) return [];
  if (language === "json") return json();
  if (language === "xml") return xml();
  if (language && typeof language === "object") return language.extension as Extension;
  return [];
}

function colourExtension(colours: Colours): Extension {
  if (colours === "syntax") return syntaxColours;
  if (!colours) return [];
  return typeof colours === "function"
    ? lexerColours(colours)
    : lexerColours(colours.lexer, colours.blockComment);
}

const indentString = (indent: number | "\t") => (indent === "\t" ? "\t" : " ".repeat(indent));

function numbers(labels: readonly (number | string | null)[] | null): Extension {
  return lineNumbers({
    ...(labels && {
      formatNumber: (n: number) => (labels[n - 1] == null ? "" : String(labels[n - 1])),
    }),
    domEventHandlers: { pointerdown: selectLinesFromGutter, touchstart: selectLinesFromGutter },
  });
}

/**
 * Invisible characters CodeMirror leaves undrawn, drawn with `invisibles`: the no-break spaces
 * (U+00A0, U+202F), the zero-width space and non-joiner (U+200B, U+200C) and the word joiner
 * (U+2060). The zero-width joiner (U+200D) is left alone, so emoji sequences stay whole.
 */
const INVISIBLES = /[\t\u00a0\u202f\u200b\u200c\u2060]/;

/**
 * What an editor's extensions and its `Editor` share: the compartments its settings live in,
 * and the language chosen. One set per view; `editorSlots` makes it from the options.
 */
export interface EditorSlots {
  language: Compartment;
  colours: Compartment;
  indent: Compartment;
  gutter: Compartment;
  undo: Compartment;
  readOnly: Compartment;
  wrap: Compartment;
  /** Line numbers and gutters are on (`gutter` option). */
  numbered: boolean;
  /** The language chosen, kept here because how much of it applies depends on the text's size. */
  languageChoice: Language;
}

export function editorSlots(options: EditorOptions = {}): EditorSlots {
  return {
    language: new Compartment(),
    colours: new Compartment(),
    indent: new Compartment(),
    gutter: new Compartment(),
    undo: new Compartment(),
    readOnly: new Compartment(),
    wrap: new Compartment(),
    numbered: options.gutter !== false,
    languageChoice: options.language ?? null,
  };
}

/**
 * Every extension an editor is made of, for a text of `size` characters: the one list behind
 * `createEditor` and the diff view's editors (`diff.ts`), so all of them behave alike. The
 * settings an `Editor` can change later sit in `slots`. `carried`, an earlier view's
 * `historyOf`, carries its undo history and tag into a view made again for the same text.
 */
export function editorExtensions(
  options: EditorOptions,
  slots: EditorSlots,
  size = options.text?.length ?? 0,
  carried?: unknown
): Extension[] {
  const from = carried as Carried | undefined;
  const { language, colours, indent, gutter, undo, readOnly, wrap } = slots;
  /** An `onFolds` call is waiting for the next frame. */
  let foldsPending = false;

  const extensions: Extension[] = [
    Prec.highest(keymap.of((options.keys ?? []).map((k) => ({ key: k.key, run: () => k.run() })))),
    gutter.of(slots.numbered ? numbers(null) : []),
    slots.numbered ? folding : codeFoldingOnly,
    slots.numbered ? highlightActiveLineGutter() : [],
    options.exact
      ? [
          EditorState.lineSeparator.of("\n"),
          specialChars({ exact: true, extra: options.invisibles ? INVISIBLES : /\t/ }),
        ]
      : [
          specialChars(options.invisibles ? { extra: INVISIBLES } : {}),
          closeBrackets(),
          options.closeBrackets === undefined
            ? []
            : closeBracketsLanguageData(options.closeBrackets),
        ],
    // Inside the compartment, so a "new" text still drops what was carried in.
    undo.of(
      from?.history === undefined ? history() : [history(), historyField.init(() => from.history)]
    ),
    tagField.init(() => (from ? from.tag : (options.tag ?? null))),
    tagHistory,
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    EditorState.tabSize.of(2),
    indentOnInput(),
    bracketMatching(),
    rectangularSelection(),
    highlightActiveLine(),
    highlightSelectionMatches({ minSelectionLength: 2 }),
    keymap.of(editorKeys),
    expandExtension,
    marks.field,
    highlights.field,
    notes.field,
    errorField,
    siteTheme,
    language.of(languageExtension(slots.languageChoice, size)),
    wrap.of(options.lineWrapping ? EditorView.lineWrapping : []),
    options.lineDirection ? lineDirection : [],
    colours.of(colourExtension(options.colours ?? null)),
    indent.of(indentUnit.of(indentString(options.indent ?? 2))),
    readOnly.of(EditorState.readOnly.of(options.readOnly ?? false)),
    // Files dropped on the editor are the app's to open, not text to insert.
    EditorView.domEventHandlers({
      drop: (e) => e.dataTransfer?.types.includes("Files") ?? false,
    }),
    EditorView.updateListener.of((u) => {
      // Only undo and redo: a tag the app set itself is one it knows.
      const restored = u.transactions.some(
        (tr) => !tr.annotation(fromCode) && tr.effects.some((e) => e.is(setTag))
      );
      if (restored) options.onTag?.(u.state.field(tagField));
      if (u.docChanged) {
        const user = u.transactions.some((tr) => tr.docChanged && !tr.annotation(fromCode));
        options.onChange?.(user);
      }
      if (u.docChanged || u.selectionSet) options.onSelection?.();
      if (u.focusChanged) options.onFocus?.(u.view.hasFocus);
      const onFolds = options.onFolds;
      if (
        onFolds &&
        !foldsPending &&
        (u.docChanged ||
          foldedRanges(u.startState) !== foldedRanges(u.state) ||
          syntaxTree(u.startState) !== syntaxTree(u.state))
      ) {
        foldsPending = true;
        requestAnimationFrame(() => {
          foldsPending = false;
          onFolds();
        });
      }
    }),
  ];
  const { onScroll } = options;
  if (onScroll) extensions.push(EditorView.domEventHandlers({ scroll: () => void onScroll() }));
  if (options.placeholder) extensions.push(placeholderText(options.placeholder));
  // The text is already a tab stop (contenteditable); tabindex says so to checkers such as axe,
  // which otherwise take a long text's scroller for a region the keyboard cannot reach. Every
  // editor carries it, labelled or not.
  extensions.push(EditorView.contentAttributes.of({ tabindex: "0" }));
  if (options.label)
    extensions.push(EditorView.contentAttributes.of({ "aria-label": options.label }));

  return extensions;
}

/** A view's undo history and tag, to carry into a view made again (`editorExtensions`). */
export const historyOf = (state: EditorState): unknown =>
  ({ history: state.field(historyField, false), tag: state.field(tagField) }) satisfies Carried;

export function createEditor(parent: HTMLElement, options: EditorOptions = {}): Editor {
  const slots = editorSlots(options);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.text ?? "",
      extensions: editorExtensions(options, slots),
    }),
  });
  return wrapView(view, slots);
}

/** The `Editor` API over a view made from `editorExtensions` with these `slots`. */
export function wrapView(view: EditorView, slots: EditorSlots): Editor {
  const { language, colours, indent, gutter, undo, readOnly, wrap } = slots;

  const scrollEffect = (from: number, to: number, where: ScrollTo) =>
    EditorView.scrollIntoView(EditorSelection.range(from, to), {
      y: where === "top" ? "start" : where,
      yMargin: where === "top" ? 20 : 5,
    });

  const clamp = (n: number) => Math.max(0, Math.min(n, view.state.doc.length));

  /** Structure depends on size: a text grown past the limit drops it, and back. */
  const reconfigureLanguageFor = (size: number): StateEffect<unknown> | null => {
    const was = view.state.doc.length > MAX_STRUCTURED;
    const now = size > MAX_STRUCTURED;
    return was === now ? null : language.reconfigure(languageExtension(slots.languageChoice, size));
  };

  return {
    dom: view.dom,
    get text() {
      return view.state.doc.toString();
    },
    get tag() {
      return view.state.field(tagField);
    },
    get lineCount() {
      return view.state.doc.lines;
    },
    get selection() {
      const { from, to, head } = view.state.selection.main;
      return { from, to, head };
    },
    get topOffset() {
      const top = view.scrollDOM.getBoundingClientRect().top - view.documentTop;
      return view.lineBlockAtHeight(Math.max(0, top || 0)).from;
    },

    get focused() {
      return view.hasFocus;
    },

    setText(next, how = "edit", tag?: unknown) {
      // As the editor will hold it (exact text keeps its own line ends), so what differs is found.
      if (view.state.facet(EditorState.lineSeparator) === undefined)
        next = next.replace(/\r\n?/g, "\n");
      // Just shown after being hidden, the view has no height measured yet, and would draw all of a
      // long text rather than the lines in sight: asking where something is makes it measure.
      if (!view.inView && view.dom.offsetParent) {
        view.requestMeasure();
        view.coordsAtPos(0);
      }
      const current = view.state.doc.toString();
      const languageEffect = reconfigureLanguageFor(next.length);
      const tagEffect = tag === undefined ? [] : [setTag.of(tag)];
      if (how === "new") {
        // Everything replaced, with the history dropped and started again.
        view.dispatch({
          changes: { from: 0, to: current.length, insert: next },
          selection: EditorSelection.cursor(0),
          effects: [
            undo.reconfigure([]),
            ...(languageEffect ? [languageEffect] : []),
            ...tagEffect,
          ],
          annotations: [fromCode.of(true), Transaction.addToHistory.of(false)],
          scrollIntoView: true,
        });
        view.dispatch({ effects: undo.reconfigure(history()) });
        return;
      }
      const change = minimalChange(current, next);
      // The same text under another tag is still a step of its own.
      if (!change && !(tagEffect.length && tag !== view.state.field(tagField))) return;
      view.dispatch({
        ...(change && { changes: change }),
        effects: [...(languageEffect ? [languageEffect] : []), ...tagEffect],
        annotations: [
          fromCode.of(true),
          how === "edit" ? isolateHistory.of("full") : Transaction.addToHistory.of(false),
        ],
        userEvent: "input.replace",
      });
    },

    select(from, to = from, { scroll = "center", focus = false } = {}) {
      from = clamp(from);
      to = clamp(to);
      const [a, b] = from <= to ? [from, to] : [to, from];
      const hidden: StateEffect<unknown>[] = [];
      foldedRanges(view.state).between(a, b, (f, t) => {
        // Touching a fold at its edge does not hide the selection; overlapping it does.
        if (f < b && t > a) hidden.push(unfoldEffect.of({ from: f, to: t }));
      });
      view.dispatch({
        selection: EditorSelection.range(from, to),
        effects: scroll ? [...hidden, scrollEffect(a, b, scroll)] : hidden,
        userEvent: "select",
      });
      if (focus) view.focus();
    },

    position(offset) {
      const line = view.state.doc.lineAt(clamp(offset));
      return { line: line.number, column: clamp(offset) - line.from + 1 };
    },

    line(n) {
      const doc = view.state.doc;
      return n >= 1 && n <= doc.lines ? doc.line(n).text : "";
    },

    focus: () => view.focus(),

    setMarks(list) {
      view.dispatch({ effects: marks.set.of(list) });
    },

    setHighlights(list) {
      view.dispatch({ effects: highlights.set.of(list) });
    },

    setNotes(list) {
      view.dispatch({ effects: notes.set.of(list) });
    },

    setError(error) {
      const current = view.state.field(errorField);
      if (!error) {
        if (current) view.dispatch({ effects: setErrorEffect.of(null) });
        return;
      }
      const from = clamp(error.from);
      const to = clamp(error.to ?? errorEnd(view.state, from));
      if (
        current &&
        current.from === from &&
        current.to === to &&
        current.message === error.message
      )
        return;
      view.dispatch({ effects: setErrorEffect.of({ from, to, message: error.message }) });
    },

    setColours(next) {
      view.dispatch({ effects: colours.reconfigure(colourExtension(next)) });
    },

    setReadOnly(next) {
      view.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(next)) });
    },

    setLanguage(next) {
      if (next === slots.languageChoice) return;
      slots.languageChoice = next;
      view.dispatch({
        effects: language.reconfigure(languageExtension(next, view.state.doc.length)),
      });
    },

    setLineWrapping(on) {
      view.dispatch({ effects: wrap.reconfigure(on ? EditorView.lineWrapping : []) });
    },

    setIndent(next) {
      view.dispatch({ effects: indent.reconfigure(indentUnit.of(indentString(next))) });
    },

    setLineLabels(labels) {
      if (!slots.numbered) return;
      view.dispatch({ effects: gutter.reconfigure(numbers(labels)) });
    },

    foldAll() {
      const { state } = view;
      const tree = ensureSyntaxTree(state, state.doc.length, 2_000) ?? syntaxTree(state);
      const folded = foldedKeys(state);
      const effects: StateEffect<unknown>[] = [];
      visitFoldTargets(state, tree, (r) => {
        if (!folded.has(rangeKey(r.from, r.to))) effects.push(foldEffect.of(r));
      });
      if (effects.length) view.dispatch({ effects });
    },

    get canFold() {
      return canFoldMore(view.state);
    },

    get hasFolds() {
      return foldedRanges(view.state).size > 0;
    },

    unfoldAll: () => void unfoldAll(view),

    scrollTo(offset, where = "center") {
      const at = clamp(offset);
      const scroller = view.scrollDOM;
      // Line heights off screen are estimates until drawn: place it, then again once measured.
      const place = (top: number, height: number) => {
        const room = scroller.clientHeight;
        if (where === "nearest") {
          if (top < scroller.scrollTop) scroller.scrollTop = top - 5;
          else if (top + height > scroller.scrollTop + room)
            scroller.scrollTop = top + height - room + 5;
        } else {
          scroller.scrollTop = where === "top" ? top - 20 : top - (room - height) / 2;
        }
      };
      const block = () => {
        const b = view.lineBlockAt(at);
        return {
          top:
            b.top + (view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop),
          height: b.height,
        };
      };
      const first = block();
      place(first.top, first.height);
      view.requestMeasure({
        read: block,
        write: (b) => {
          if (Math.abs(b.top - first.top) > 1) place(b.top, b.height);
        },
      });
    },
  };
}
