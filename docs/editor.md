# Shared editor

`@tools/editor` supplies CodeMirror 6 behind one API
([ADR 003](adr/003-codemirror-for-code-editing.md)). Apps import that package and never
`@codemirror/*` or `@lezer/*`.

The package exposes text, selection, marks, folds, errors, JSON and XML structure, read-only mode,
line wrapping and a theme taken from the site's colours. What a document means stays in the app:
the JSON app's parser decides what is valid, and the editor shows it.

Each consuming app exposes applicable preferences through its Settings menu. The package supplies
the editor behaviour. The app keeps its own preferences and their saved-format handling.

## How it is built

Every editor is made from one extension list, `editorExtensions(options, slots)` in
`src/editor.ts`. The settings an editor can change later (language, colours, indent, line
numbers, undo, read-only, line wrapping) each sit in a compartment, held with the language chosen
in the editor's `slots`. `wrapView(view, slots)` gives the `Editor` API over any view made from
that list, so the API does not care who made the view. `createEditor` is the two together; the
diff view below makes its views its own way and wraps them the same.

A feature that only some apps need goes behind a subpath of the package (`@tools/editor/diff`),
in its own module that builds on `editorExtensions` and `wrapView`, so apps that do not import it
never bundle its CodeMirror package. `src/index.ts` is what every app gets; `src/editor.ts` is
internal.

Options an app may turn on:

- `exact`: the text is data, kept exactly: only `\n` breaks a line (a `\r` stays a character),
  control and invisible characters are drawn as symbols, brackets are not closed as typed.
- `invisibles`: also draws the characters CodeMirror leaves undrawn: the no-break spaces (U+00A0,
  U+202F), the zero-width space and non-joiner (U+200B, U+200C) and the word joiner (U+2060).
  U+200D is left alone, so emoji sequences stay whole. Diff turns it on.
- `lineWrapping`, and later `setLineWrapping(on)`; `setLanguage(language)` changes the structure
  (and colours set to `"syntax"`) after the editor is made.
- `gutter: false` leaves out the line numbers, fold gutter and active-line gutter (folding by keys
  stays); `closeBrackets` names the opening characters closed as typed (`"\`(["`), CodeMirror's
  set by default.
- `onScroll` is called when the editor's scroller scrolls, and `topOffset` is the document offset
  of the line at the top of what is visible.
- `language` also takes a `CustomLanguage` (`{ extension }`, opaque to apps) that a subpath such
  as `@tools/editor/markdown` supplies, so the main entry imports no language it does not use.

## Diff view

`@tools/editor/diff` wraps `@codemirror/merge` (pinned exactly, like the rest of CodeMirror) for
the [Diff app](apps/diff.md). `createDiffView(parent, options)` gives two `Editor`s, `before` and
`after`, the same objects in every layout:

- `"split"`: both sides in one `MergeView` in `parent`, aligned and scrolling together;
- `"unified"`: After in its own editor (in `options.after.parent`) with Before's removed lines
  shown between its lines, struck through, and Before in a plain editor (in
  `options.before.parent`) whose edits re-compare as they land. Before is given to the merge
  package as a `Text` split on `\n` only, so its `\r`s stay;
- `"plain"`: two editors without the merge extensions, for an app comparing in its own way.

`setLayout` makes the views again and carries each side's text, selection, undo history and
settings across. Marks, highlights, notes and errors are not carried; the app sets them again.

`setFoldUnchanged(on)` folds long unchanged stretches as the package does (`margin: 3`,
`minSize: 4`), behind bars that Tab reaches and Enter or Space opens. `chunks` are the changes as
plain `{ fromA, toA, fromB, toB }` objects (whole lines; a side's `to` may be one past the end of
its text), `approximate` says the package fell back to its faster, less exact comparison, and
`onChunks` is called when they change. `next()` and `previous()` select the change after or
before the caret of the side last focused, in both sides, wrapping round. `textChunks(before,
after)` gives the chunks for two texts without a view. The comparison always uses
`diffConfig: { scanLimit: 500, timeout: 1000 }`, and the merge colours come from the site's tokens.

## Later

- Showing ordinary spaces and tabs (a "show whitespace" setting).

## Boundaries

- [Diff](apps/diff.md) keeps its own comparison rules (JSON mode, notices, the patch); the package
  shows changes and moves between them.
- [JSON](apps/json.md) and [SVG](apps/svg.md) keep their own validation, completion and
  source-editing ideas under Later. Add a shared API only when one of those needs it.
- Vim keymaps, minimaps and unrelated third-party editor plugins stay out.
- Measure bundle growth before changing an app's budget.
