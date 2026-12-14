/**
 * Control and invisible characters drawn as something to see. CodeMirror's own
 * `highlightSpecialChars` (view 6.44) leaves its marks where they were when a change lies wholly
 * above the lines in view, so they end up over the wrong characters or past the end of the text.
 * Here the lines in view are marked afresh after every change.
 */
import { countColumn, type Extension } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";

const SPECIALS =
  // oxlint-disable-next-line no-control-regex -- control characters are what it looks for
  /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u2028\u2029\u202d\u202e\u2066\u2067\u2069\ufeff\ufff9-\ufffc]/;

const NAMES: Record<number, string> = {
  0x00: "null",
  0x07: "bell",
  0x08: "backspace",
  0x0b: "vertical tab",
  0x0d: "carriage return",
  0x1b: "escape",
  0xa0: "no-break space",
  0xad: "soft hyphen",
  0x200b: "zero width space",
  0x200c: "zero width non-joiner",
  0x200e: "left-to-right mark",
  0x200f: "right-to-left mark",
  0x2028: "line separator",
  0x2029: "paragraph separator",
  0x202d: "left-to-right override",
  0x202e: "right-to-left override",
  0x202f: "narrow no-break space",
  0x2060: "word joiner",
  0x2066: "left-to-right isolate",
  0x2067: "right-to-left isolate",
  0x2069: "pop directional isolate",
  0xfeff: "byte-order mark",
  0xfffc: "object replacement",
};

/** A control character's picture (␀, ␍, ␛…), or null for one that has none. */
const controlPicture = (code: number) =>
  code < 0x20 ? String.fromCharCode(0x2400 + code) : code === 0x7f ? "␡" : null;

class CharWidget extends WidgetType {
  constructor(
    readonly code: number,
    readonly exact: boolean
  ) {
    super();
  }
  override eq(other: CharWidget) {
    return other.code === this.code && other.exact === this.exact;
  }
  toDOM() {
    const point = "U+" + this.code.toString(16).toUpperCase().padStart(4, "0");
    const name = NAMES[this.code] ?? "control character";
    const span = document.createElement("span");
    span.className = "cm-specialChar";
    span.textContent = controlPicture(this.code) ?? (this.exact ? point : "•");
    span.title = `${name[0].toUpperCase()}${name.slice(1)} (${point})`;
    span.setAttribute("aria-label", span.title);
    return span;
  }
  override ignoreEvent() {
    return false;
  }
}

/** A tab, kept as wide as the text has it, as a `cm-tab` the app may draw. */
class TabWidget extends WidgetType {
  constructor(readonly width: number) {
    super();
  }
  override eq(other: TabWidget) {
    return other.width === this.width;
  }
  toDOM() {
    const span = document.createElement("span");
    span.textContent = "\t";
    span.className = "cm-tab";
    span.style.width = `${this.width}px`;
    return span;
  }
  override ignoreEvent() {
    return false;
  }
}

/**
 * Draws the special characters, and those `extra` matches. `exact` names the ones without a
 * picture of their own by code point; otherwise each is a dot. Both say what it is on hover.
 */
export function specialChars({
  exact = false,
  extra,
}: {
  exact?: boolean;
  extra?: RegExp;
}): Extension {
  const decorator = new MatchDecorator({
    regexp: new RegExp(extra ? `${SPECIALS.source}|${extra.source}` : SPECIALS.source, "gu"),
    decoration(match, view, pos) {
      const code = match[0].codePointAt(0)!;
      if (code !== 9) return Decoration.replace({ widget: new CharWidget(code, exact) });
      const line = view.state.doc.lineAt(pos);
      const size = view.state.tabSize;
      const column = countColumn(line.text, size, pos - line.from);
      const width = ((size - (column % size)) * view.defaultCharacterWidth) / view.scaleX;
      return Decoration.replace({ widget: new TabWidget(width) });
    },
  });
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorator.createDeco(view);
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.startState.tabSize !== update.state.tabSize
        )
          this.decorations = decorator.createDeco(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations }
  );
}
