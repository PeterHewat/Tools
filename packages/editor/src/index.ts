/**
 * The code editor the apps share: CodeMirror 6 behind the few calls the apps need
 * (ADR 003). Apps import from here, never from `@codemirror/*` or `@lezer/*`. Comparing two
 * texts is the subpath `@tools/editor/diff`, so apps that do not compare never bundle it; Markdown
 * is `@tools/editor/markdown`, the same way.
 *
 * Offsets are UTF-16 offsets into the text, as `String` counts them; lines are 1-based.
 * Files dropped on the editor are left to the app (`onFileDrop` from `@tools/ui` on `dom`).
 */
export { createEditor } from "./editor.js";
export type {
  BlockComment,
  Colours,
  Editor,
  EditorError,
  EditorKey,
  EditorOptions,
  Highlight,
  CustomLanguage,
  Language,
  LineLexer,
  Mark,
  Note,
  ScrollTo,
  SetTextMode,
  Token,
} from "./editor.js";
