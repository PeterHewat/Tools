# Shared editor

`@tools/editor` supplies CodeMirror 6 behind one API
([ADR 003](adr/003-codemirror-for-code-editing.md)). Apps import that package and never
`@codemirror/*` or `@lezer/*`.

The package exposes text, selection, marks, folds, errors, JSON and XML structure, read-only mode,
line wrapping and a theme taken from the site's colours. What a document means stays in the app:
the JSON app's parser decides what is valid, and the editor shows it. The text carries
`tabindex="0"` besides being editable, so an accessibility checker sees a scrolling editor as
reachable from the keyboard.

Each consuming app exposes applicable preferences through its Settings menu. The package supplies
the editor behaviour. The app keeps its own preferences and their saved-format handling.

## How it is built

Every editor is made from one extension list, `editorExtensions(options, slots)` in
`src/editor.ts`. The settings an editor can change later (language, colours, indent, line
numbers, undo, read-only, line wrapping) each sit in a compartment, held with the language chosen
in the editor's `slots`. `wrapView(view, slots)` gives the `Editor` API over any view made from
that list, so the API does not care who made the view. `createEditor` is the two together; the
diff view below makes its views its own way and wraps them the same.

A feature that only some apps need goes behind a subpath of the package, in its own module, so
apps that do not import it never bundle its CodeMirror package: `@tools/editor/diff` builds on
`editorExtensions` and `wrapView`, `@tools/editor/markdown` supplies a `CustomLanguage`, and `@tools/editor/find` binds an app's find
bar (markup with fixed ids, styled by `@tools/editor/find.css`) to its editors: find as typed with
Match case, and Replace / All when the view shown is editable (JSON, Notes).
`src/index.ts` is what every app gets; `src/editor.ts` is internal.

Options an app may turn on:

- `exact`: the text is data, kept exactly: only `\n` breaks a line (a `\r` stays a character),
  control and invisible characters are drawn as symbols (`special-chars.ts`), brackets are not closed as typed.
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
- `lineDirection`: each line reads in the direction of its own text, for prose (Notes).
- `label` names the text for assistive technology and gives it `tabindex="0"`: the text is
  already a tab stop, and the attribute tells checkers such as axe so, which otherwise take a long
  text's scroller for a region the keyboard cannot reach.
- `tag`: a value of the app's that goes with the text, such as the name of the file it came from.
  `setText(text, how, tag)` sets it in the same step as the text, and undo and redo put back the
  one that went with each step, even a step that set the same text under another tag; `onTag` is
  called when they do (before `onChange`, if the text changed too), and `editor.tag` reads it.
  Diff keeps each side's file name and language in it.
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

`setLayout` makes the views again and carries each side's text, selection, undo history, tag and
settings across. Marks, highlights, notes and errors are not carried; the app sets them again.

`setFoldUnchanged(on)` folds long unchanged stretches as the package does (`margin: 3`,
`minSize: 4`), behind bars that Tab reaches and Enter or Space opens. `chunks` are the changes as
plain `{ fromA, toA, fromB, toB }` objects (whole lines; a side's `to` may be one past the end of
its text), `approximate` says the package fell back to its faster, less exact comparison, and
`onChunks` is called when they change. `next()` and `previous()` select the change after or
before the caret of the side last focused, in both sides, wrapping round. `textChunks(before,
after)` gives the chunks for two texts without a view. The comparison always uses
`diffConfig: { scanLimit: 500, timeout: 1000 }`, and the merge colours come from the site's tokens.

## Markdown

`@tools/editor/markdown` is Markdown for the [Notes app](apps/notes.md), with `@lezer/markdown`
and `@codemirror/lang-markdown` pinned exactly. It exports:

- `markdownLanguage`, a `CustomLanguage` for `createEditor`'s `language`: CommonMark with `GFM`
  (`Table`, `TaskList`, `Strikethrough`, `Autolink`) and front matter, its colours and its keys,
  as one extension. Colours are the classes `t-heading`, `t-emphasis`, `t-strong`, `t-strike`,
  `t-link`, `t-url`, `t-code`, `t-quote` and `t-mark` (the `#`, `*`, `` ` ``, `>`, list and
  `[ ]` marks, and front matter), drawn with the site's tokens, so they need no `colours` option.
  The keys sit below an app's own `keys`: Mod-B and Mod-I add or remove `**` or `*` around each
  selection (with the stars inside it or just outside it; an empty selection gets the pair with
  the caret between), Enter continues a list or quote and on an empty item ends the list
  (`insertNewlineContinueMarkupCommand({ nonTightLists: false })`, so a tight list is never made
  loose), and Backspace removes a level of its markup (`deleteMarkupBackward`). Like any language, it is
  left off above 30,000,000 characters, keys and colours with it.
- `parseMarkdown(text)`: the same parser's tree as plain `{ type, from, to, children }` objects
  with Lezer's node names, the root a `Document`, so an app never imports `@lezer/*`.

A note is prose, so its editor also takes the prose options above: `gutter: false`,
`lineWrapping`, ``closeBrackets: "`(["``, `onScroll` and `topOffset`.

**Front matter** is a block extension in `src/markdown.ts`: only when the first line is `---` and
a later line is `---` (each may end in spaces or tabs), a `FrontMatter` node spans both lines,
with a `FrontMatterMark` for each and the `FrontMatterContent` between (possibly empty). Only
`---` closes it; without a closing line the text is ordinary Markdown. Whether the first line
opens front matter depends on a line that may be far below, so the parser never reuses the old
tree's first block, or anything inside old front matter, when the editor parses again after an
edit.

**`@codemirror/lang-markdown`, measured** (Vite library build, minified, `gzip -9`, December
2026): `@lezer/markdown` with `GFM` and the CodeMirror pieces it needs came to 96,584 bytes;
adding the package's two commands and its CommonMark language data came to 99,250 bytes
(+2.6 KiB). Neither build held any of its HTML, CSS or JavaScript languages (no lang-html
attribute names, lang-css colour names or JavaScript node names), so it is used rather than
ported. The whole subpath adds 16.0 KiB to an app using `createEditor` (139,657 → 156,078 bytes);
`@lezer/markdown` with `GFM` alone is about 20 KiB. `markdown()` itself is not used: it would
bring the HTML language in.

## Later

- Showing ordinary spaces and tabs (a "show whitespace" setting).
- `setLabel(label)`, to change the text's accessible name after the editor is made (Notes sets
  `aria-label` on `.cm-content` itself as the title changes).

## Boundaries

- [Diff](apps/diff.md) keeps its own comparison rules (JSON mode, notices, the patch); the package
  shows changes and moves between them.
- [JSON](apps/json.md) and [SVG](apps/svg.md) keep their own validation, completion and
  source-editing ideas under Later. Add a shared API only when one of those needs it.
- Vim keymaps, minimaps and unrelated third-party editor plugins stay out.
- Measure bundle growth before changing an app's budget.
