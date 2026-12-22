# Diff

Compare two texts or JSON documents, with clear changes and navigation.

Diff is for the moments when two versions of something are at hand and the question is what
changed: a config file before and after an edit, two API responses, an SVG exported today and last
week, a paragraph someone rewrote. Both sides are pasted, typed, opened or dropped, stay editable,
and the comparison follows every edit. Nothing leaves the page, and it works offline.

Catalog entry: slug `diff`, name "Diff", no `title` (the name is not an abbreviation), tags
`diff`, `compare`, `text`, `json`, `developer`, `status: "stable"`, `listed: true` and `art: true`.
The blurb is the roadmap's purpose line. The icon is a 24 × 24 path of two offset documents.
`compactHome: 675` and `compactHeader: 637` are measured on the built app ([Screen](#screen)), and
`jsBudget` is set from the measured build ([Size and speed](#size-and-speed)).

## Sides

The two sides are **Before** and **After**. Text only in Before is removed (red), text only in
After is added (green), and a line changed in place shows both with the changed characters marked
within it. The names say which way the change goes in every layout, which "left" and "right" would
not once the view is unified.

Each side is an editor from `@tools/editor` in `exact` mode: only `\n` breaks a line, a `\r` stays
a character and is drawn as ␍, and invisible characters are drawn as symbols. CodeMirror already
draws the byte-order mark and control characters; Diff turns on the editor's `invisibles` option
([Packages](#packages)), which adds the no-break spaces (U+00A0, U+202F), the zero-width space and
non-joiner (U+200B, U+200C) and the word joiner (U+2060). The zero-width joiner (U+200D) is left
alone, so emoji sequences stay whole. That is what lets Copy and Download give back exactly what
came in, and lets a difference nobody can see still be shown. Both editors keep their line numbers.

Colours follow the content: JSON gets the JSON syntax, XML and SVG the XML syntax, anything else
stays plain. When a file is opened, the language comes from its extension: `.json`, `.jsonc`,
`.json5`, `.geojson` and `.webmanifest` are JSON; `.xml`, `.svg`, `.xsd`, `.xsl`, `.plist` and
`.html` are XML. Otherwise it comes from the first non-space character (`{` or `[` is JSON, `<` is
XML), decided again only on Open, a paste into an empty side, or Clear, never as the text is
edited.

Each side's heading row (`.ui-row` above its editor) holds its name, then a note: the file name
once one is opened and its line count ("notes.txt · 120 lines", where a final line break does not
start another line), and what went wrong or what JSON
mode found. Then its own buttons: **Open** (`pickFiles`), **Copy** (`copyText`), **Download**
(`downloadText`, named after the opened file or `before.txt` / `after.txt`) and **Clear**. On a
narrow side the buttons wrap under the name. Opening, dropping and clearing are one undo step in
that editor (`setText(text, "edit", tag)`), and so is Swap on each side. The side's file name and
language are the editor's `tag`, so undoing the step brings back the name and language that went
with the text before it, and redo the ones it set.

Dropped files: one file on a side's editor fills that side; one file anywhere else fills Before if
it is empty, otherwise After; two files fill Before then After, in the order the browser gives
them. More than two are refused in the alert above the sides: "Diff compares two files at a time."

Files are read as UTF-8 with `textFromBytes` from `@tools/bytes` (fatal, byte-order mark kept). A
file that is not valid UTF-8 or holds a NUL byte is refused for that side, which keeps its text,
and its heading says why until the side changes: "photo.png is not text: Diff compares UTF-8
text." A file starting with a UTF-16 byte-order mark says so by name: "notes.txt is UTF-16 text:
Diff compares UTF-8 text. Save it as UTF-8 first." Each side is capped at 10 MiB of UTF-8: a file
over it is refused before it is read ("big.log is too large: Diff compares up to 10 MiB a side."),
and a paste that would take a side over it is refused the same way ("That paste is too large: …").

**Swap** in the header exchanges the two sides, texts and file names together.

## Text mode

Text mode, which a new tab opens on, diffs the texts character by character and groups the changes
into whole lines, marking changed characters within them. It is `@codemirror/merge`, reached only
through `createDiffView` in `@tools/editor/diff` ([below](#packages)). Both sides scroll together.

- **Side by side** puts Before and After next to each other, aligned, with spacers where one side
  has lines the other lacks. Both are editable.
- **Unified** shows one editor holding After, with Before's removed lines between its lines,
  struck through (the strike-through comes from the site theme; the package sets none). One
  removal shows at most 2,000 lines (`deletedChunkMaxLines`). After is edited there. Before is
  edited in its own card above, which folds to its heading row ("Before notes.txt · 120 lines")
  behind the chevron at its start. The card folds when unified view opens while Before holds text,
  when a file or Swap fills Before, and when a draft with both sides filled is restored; never as
  the text is typed.

The View control in the header is a menu: **Side by side**, **Unified** and **Automatic**.
Automatic, where a new tab starts, lets the width decide: side by side from 720px, unified below,
re-decided as the window is resized. Choosing Side by side or Unified keeps that choice
(`tools.diff.prefs`) at every width until Automatic is chosen again. On a phone, side by side still
works, half the width each; the Wrap setting decides whether long lines wrap.

**Fold unchanged** (Settings, on by default) uses the package's `collapseUnchanged` with
`margin: 3` and `minSize: 4`: a stretch of unchanged lines between two changes folds once it has at
least 10 lines (7 at the start or end of the text), leaving three lines beside each change, behind a
bar naming how many lines it hides. Each bar is focusable (`tabindex="0"`, `role="button"`), and
pressing it, or Enter or Space on it, opens it.

**Previous** and **Next** in the header move to the change before or after the caret of the side
last focused, wrapping round at either end, selecting the change in both sides and scrolling it
into view. In JSON mode they step through the Changes list in its order, from the change selected
last. Between them a counter reads "3 of 12" on a change, "– of 12" between changes and "No
changes" with none, when both buttons are disabled. The counter has a fixed width and tabular
figures, so the header's collapse points do not move as it changes; it is narrower on a phone,
where "No changes" takes two lines, as does anything past "888 of 888" at any width. F7 / Shift-F7
and Alt-ArrowDown / Alt-ArrowUp do the same from anywhere on the page; F7 alone is caret browsing
in Firefox.

**Copy diff** and **Download diff** (in the "⋯" menu at the end of After's heading row) give the
comparison as a git-style unified diff with one name: `--- a/<name>` and `+++ b/<name>`, where the
name is Before's file name or `text.txt`, written as git writes names (ended by a tab when it holds
a space, which `patch` would otherwise take as its end, and C-quoted when it holds a quote, a
backslash or a control character), then `@@` hunks with three lines of context, and
`\ No newline at end of file` where a side does not end in a line break. `git apply` and `patch`
both apply it to that one file. Download names it `<name>.diff`. Header and `@@` lines end in LF;
content lines keep their own endings, so a CRLF file gives CRLF content lines. The patch is built
from the two texts and the view's chunks (in JSON mode, the chunks `textChunks` finds for the two
texts), which are the texts' real differences; an approximate diff still gives a correct patch,
only a less minimal one. Both are disabled while the texts are the same.

### Ignore

Settings has three switches under **Ignore**, all off by default:

- **Line endings**: a carriage return at the end of a line, so CRLF equals LF. The final line
  break counts as one: a last line with no break equals the same line with one.
- **Trailing whitespace**: spaces and tabs at the end of a line.
- **Amount of whitespace**: any run of spaces and tabs equals one, and trailing ones are ignored too,
  as git's `-b`. Whitespace is never the same as none: `ab` and `a b` still differ.

With any of them on, Text compares in the diff view's `"plain"` layout, as JSON mode does: the
sides are not lined up, Fold unchanged and View have no effect, and View is disabled. The whole
texts are compared line by line when typing pauses for 300 ms (`lib/line-compare.ts`): each
line's key is the line with what is ignored taken out, and a Myers diff over the keys (JSON mode's,
with its cost cap; past it, what is left is one change and the status line says the changes are
approximate) gives chunks of whole lines in the texts' own offsets. Lines changed on both sides are
highlighted as changed, the others as added or removed. Previous, Next and the counter step through
them, selecting the lines in both sides. The status line says "Ignoring line endings and trailing
whitespace." or, when nothing else differs, "No differences apart from line endings and trailing
whitespace."; the notices below are not shown, since they explain what is now ignored. Copy diff
and Download diff stay exact (`textChunks`), so the patch always gives After.

### Notices

The status line below the sides explains differences that are hard to see. When the texts differ
but are equal once the byte-order mark, line endings, final line break, trailing whitespace and
Unicode normalisation are set aside, it names every one of those causes that applies, in that
order: "Only the byte-order mark and line endings differ: Before starts with a BOM and uses CRLF,
After uses LF." A side whose lines end in more than one way has "mixed line endings". Text that
differs only in Unicode normalisation is "Same text in a different Unicode normalisation"; it says
NFC or NFD only when each side is entirely that form. Identical texts give "No differences".

A notice names the cause and nothing more; to compare without line endings or whitespace, turn on
[Ignore](#ignore), which shows changed lines instead of notices. The
notices are worked out from the two texts in `lib/notices.ts`, not from the view.

When both sides are JSON objects or arrays and they differ, the status line adds "Both sides are
JSON." with **Compare as JSON**. After a reload that dropped a draft too large to keep, it says
"The texts were too large to keep across a reload: open them again." until something changes.

## JSON mode

JSON mode compares what two documents mean, not how they are written. Object keys may come in any
order; array items keep theirs. A key missing on one side is added or removed, never the same as
`null`. Numbers are compared as exact decimals without rounding: `1.0`, `1` and `1e0` are equal,
`0` and `-0` are equal, and `9007199254740993` differs from `9007199254740992`, which
`JSON.parse` would make equal. Strings are compared decoded with `JSON.parse(raw)`, so `"é"`
equals `"é"`. Text mode remains the way to see how two documents are written.

Both sides are parsed with `parse` from `@tools/json-core`. Almost-JSON (comments, trailing commas,
single quotes, the rest of the repairs the JSON app fixes) is compared as the JSON it stands for,
and the side's heading says so: "Almost JSON: 2 comments". `NaN` and `Infinity`, which the parser
repairs to `null`, compare as `null`, and the heading names that repair like any other. A repeated
key keeps its last value, as `JSON.parse` does, and the heading names it: "Key "id" repeated at
line 14; the last one counts". A side that does not parse shows the parser's message underlined at
its place (`setError`) and compares nothing, rather than comparing whatever came before the error;
its heading says "Not JSON, line 3: …" in the error colour and offers **Open in JSON**, which
opens the [JSON app](json.md) on that side's text to fix it. Editing the inputs never rewrites
them: JSON mode neither formats nor sorts.

The status line says "No differences in meaning." when the documents mean the same, and "Before is
not JSON: nothing is compared." (or After, or both) while a side does not parse. A side with nothing
in it is no error: "After is empty: nothing to compare yet."

Switching between Text and JSON keeps both editors, their text and their undo history: JSON mode
uses the diff view's `"plain"` layout, two editors without the merge extensions.

### How changes are found

A change is **added** (only in After), **removed** (only in Before) or **changed** (both have a
value at that path and they differ, including a change of type). Objects are matched by key. A
value added or removed is one change however much it holds.

Arrays are matched in order. The items equal at the start and end are set aside first; the rest are
paired by a diff over their fingerprints (the app's own Myers diff, O(ND)), so an item inserted at
the front is one addition rather than every item changed. The diffs of one comparison share a cost
cap of 10⁷ steps, which counts the numbers each diff's trace keeps and so bounds its memory (about
40 MB); once it is spent, items are paired in order instead and the status line says "Large arrays: changes are
approximate." Within each run of unpaired items, when Before's run and After's are the same length
they are paired by position: two objects or two arrays are compared inside, any other pair is
**changed**. When the runs differ in length, the items are added or removed whole.

Fingerprints are hashes of each value's meaning, computed bottom up and confirmed by a full
comparison when two match. An object's hash is taken over its keys sorted, so key order does not
count, and a repeated key counts by its last value. Both walks use an explicit stack, as the parser
does, so nesting as deep as `JSON.parse` accepts cannot overflow the call stack.

### Showing them

The two sides stay as written, in two panes without the merge view's alignment, since key order
may differ. Each change is highlighted where it is (`setHighlights`): a removed value or member in
Before, an added one in After, a changed value in both. Below the panes, the **Changes** card lists
every change: its path, its kind, and the two values on one line each, a scalar as written and a
container summarised ("object, 4 keys"). The list follows After's document order; a removal is
placed after its nearest sibling kept in After. Its note counts them ("3 changes"), or says
"Showing 1,000 of 4,210" when it shows only the first 1,000; Previous and Next still visit every
change. The card is hidden in Text mode and while a side does not parse.

Selecting a change in the list, or with Previous / Next and their keys, selects its value in both
sides (`select` with `focus: false`) and marks its row (`aria-current`). Paths are written as the
JSON app writes them, `data.items[3].id` or, by the Settings choice, the JSON Pointer
`/data/items/3/id`. A change at the root is labelled "(root)", since both forms are empty there. A
path differs on each side when array items moved, and then both are given: `items[3] → items[4]`.
**Copy changes** on the card copies the list as text, one tab-separated line a change: kind,
path (or both paths), Before's value, After's value.

The View menu does not apply in JSON mode and is disabled. The panes are side by side from 720px,
each 55% of the window's height, and stacked below, each 40%, with the Changes card after them;
the page scrolls.

## Screen

The header is one row: the build's "‹ Tools Diff", then **Text | JSON** (a
`.ui-seg`), the View menu (`.ui-menu`), **Swap**, then Previous, the counter and Next as one
`.ui-seg`. In `.ui-header-end`: the Settings cog (`.ui-menu`), "⋯" once something has folded into
it, the theme switch and Help (`.ui-dock`), both wired by `bindToolHelp("diff")`.

Settings holds Fold unchanged and Wrap long lines (on by default), the three Ignore switches (off
by default), each a `.ui-switch`, and the JSON path style as two items, JavaScript and JSON
Pointer, marked with `aria-checked`.

The header collapses in levels, each at the width where the one before stops fitting, measured on
the built app in Chromium, Firefox and WebKit with DejaVu Sans, the font `system-ui` falls back to on the CI
runner (with its slight hinting: full hinting comes out 1–2px narrower), which is wider than most desktop fonts, and widest in Firefox. "Fits from" is the narrowest width at which the
row still fits with no sideways scroll:

| Width        | Header                                                                       |
| ------------ | ---------------------------------------------------------------------------- |
| 676px and up | "‹ Tools Diff", everything in the bar (fits from 676px)                      |
| 638–675px    | "‹ Diff" (`compactHome: 675`; fits from 638px)                               |
| 598–637px    | "‹" (`compactHeader: 637`; fits from 598px)                                  |
| 490–597px    | View and Swap fold into "⋯" (`FOLD_VIEW` in `lib/header.ts`; fits at 490px)  |
| below 490px  | the phone row: Text / JSON and Settings fold in too (`PHONE`; fits at 320px) |

The phone row is "‹", Previous, the counter, Next, "⋯", the theme switch and Help, and never
wraps. "⋯" holds every section and CSS shows those whose controls have left the bar, so the first
paint is already right; `styles.css` holds the same widths in its media queries, and a test keeps
them equal to `lib/header.ts`. Buttons keep their size at every width.

Help explains Before and After and the colours, Text and JSON mode and what JSON mode treats as
equal, the status-line notices, the keys, and that nothing is uploaded.

## Stored

- **Preferences**, `tools.diff.prefs` in localStorage, read field by field with a default for
  anything missing or unknown (`parsePrefs`, as in the JSON app), so reading them never fails:
  `view` (`"split"`, `"unified"`, or absent for Automatic), `foldUnchanged`, `wrap`, `pathStyle`
  (`"js"` or `"pointer"`, as the JSON app names it), and `ignore` (`lineEndings`, `trailing`,
  `amount`, each on only when `true`).
- **The tab's draft**, `readDraft` / `writeDraft("diff", 1, …)`, written as typing pauses
  (`debounce`, 500 ms) and as the page is left: `before`, `after`, `beforeName`, `afterName` and
  `mode` (`"text"` or `"json"`). Each field is read with a default, so another app can write only
  the two texts. Over 2 MB, the draft is dropped and after a reload the page says the texts were
  too large to keep and should be opened again, as the JSON app does. Which change was selected,
  folds and scroll are not kept.
- Nothing else: no history of comparisons, no share links (the texts are the point and would leave
  the page in the URL), no IndexedDB.

The preferences never fail to read. The draft is versioned and fails closed: `readDraft` refuses
a draft of another version, the page says to clear the app's storage and keeps saying so (no other
message or drop clears it), and the stored draft is left as it is, never written over.

## Hand-offs

Another app opens Diff on two texts by writing its draft, `writeDraft("diff", 1, { before, after,
mode })`, and following a plain link to `../diff/`, as Codec and Digests open each other. No app
does so yet (see [Later](#later)). Diff hands off to JSON with **Open in JSON**, writing the JSON
app's draft (`{ text }`, version 1) for the tab. A side over the JSON app's 2 MB draft limit writes
nothing, and its heading says "Too large to open in JSON; download it instead".

## Accessibility and keys

Each editor is labelled ("Before", "After"). Changes are never colour alone: changed lines carry a
gutter marker, removed text in the unified view is struck through, and the Changes list names each
kind in words. Moving to a change is spoken by a polite live region kept out of sight beside the
counter: "Change 3 of 12: lines 40 to 42", or "Change 2 of 12: removed, Before lines 8 to 9". The
counter itself is not a live region, since it changes as you type. The status line is a polite
live region updated after typing pauses, not on each edit. F7 / Shift-F7 and Alt-ArrowDown /
Alt-ArrowUp move between changes, a fold bar opens on Enter or Space, Escape closes a menu or Help
and returns focus to its button, and every header control is reachable by Tab. The merge view's
colours come from the site's tokens in both themes, at contrast that passes the axe check.

## Size and speed

Comparisons run on the main thread. The text diff is `@codemirror/merge`'s own, given
`diffConfig: { scanLimit: 500, timeout: 1000 }` explicitly, since a given config replaces the
package's default. Past those limits it falls back to a faster, less exact comparison; the wrapper
reads that from `Chunk.precise`, and the status line then says "Large and very different: changes
are approximate." The merge view re-compares as each edit lands, re-diffing only about 1,000
characters round the edit, so no pause is put in front of it. The status line waits 300 ms after
typing pauses, and so does JSON mode's comparison. The last two texts parsed are kept with what
parsing found, so after an edit only the side that changed is parsed again, by the status line and
JSON mode alike; a 9 MiB JSON side still takes about a second to compare. Texts already over the
draft's 2 MB are not serialised to find that out. Sides are capped at 10 MiB each, and a paste
counts against the cap what it leaves, not what it replaces.

Budget: the built app is 147.9 KiB gzipped, all of it in the entry: `@tools/editor` about 120 KiB,
`@codemirror/merge` about 18 KiB, the app's own code and `@tools/json-core` the rest. The catalog
sets `jsBudget: { entryGzip: 155, totalGzip: 155 }` (KiB). Nothing is lazy-loaded: the merge view
is what the first paint shows, and the JSON comparison is too small to be worth a chunk (the
service worker precaches every chunk anyway).

## Code

`apps/diff/src`:

- `main.ts`: wiring: the diff view and its sides, files and dropping, the draft, hand-offs, Previous
  / Next and the counter, the status line, the Ignore comparison, JSON mode and the Changes card.
- `lib/prefs.ts`: `parsePrefs`, `readPrefs`, `writePrefs`.
- `lib/session.ts`: the draft's fields read with defaults, and written.
- `lib/files.ts`: reading a `File` for a side: size cap, UTF-8, NUL and UTF-16 checks, language
  from the extension or the text.
- `lib/notices.ts`: from the two texts, when they differ but are equal once the byte-order mark,
  line endings, final line break, trailing whitespace and Unicode normalisation are set aside, the
  causes that apply, in that order, and the sentence that names them.
- `lib/line-compare.ts`: pure; the Ignore settings' comparison: each line's key, and the whole-line
  chunks of a Myers diff over the keys.
- `lib/patch.ts`: pure; the git-style unified diff from the two texts, the name and the chunks.
- `lib/json-compare.ts`: the structural comparison over two `JsonNode` trees: exact decimals,
  decoded strings, fingerprints, array pairing (its own Myers diff with the cost cap); returns
  changes with paths and source spans on each side.
- `lib/changes-list.ts`: the Changes card's order, paths, value summaries, its note and the text
  Copy changes gives.
- `lib/header.ts`: the menus, the mode and view controls, and the collapse widths.

### Packages

- `@tools/editor` holds `@codemirror/merge` at an exact pin behind a subpath export,
  `@tools/editor/diff`, so apps that do not compare never bundle the merge package
  ([editor description](../editor.md#diff-view)). It exports `createDiffView(parent, options)`,
  where `options` gives `before` and `after` as editor options with their own `parent`, and
  `layout`, `foldUnchanged` and `onChunks`:
  - two `Editor`s (`before`, `after`) with the usual API. `createEditor`'s extension list is one
    builder that both use, and the `Editor` object is split from its construction (`wrapView`), so
    the merge view's two `EditorView`s get the same `Editor` as any other. They stay the same
    objects across layouts;
  - `setLayout("split" | "unified" | "plain")`, where `"plain"` is two editors without the merge
    extensions, for JSON mode. A layout change re-creates the views and carries text, selection,
    settings and undo history across. Marks, highlights and errors are not carried: the app sets
    them again. Unified view is given Before as a `Text` built with `split("\n")`, since a string
    would lose its `\r`s, and edits to Before re-compare it;
  - `setFoldUnchanged(on)` (`collapseUnchanged` with `margin: 3, minSize: 4`, bars made
    focusable), `next()` / `previous()` / `select(index)` / `current()` over the chunks (the
    package's `goToNextChunk` acts on one editor and only places a cursor), `chunks` as plain
    `{ fromA, toA, fromB, toB }` objects, `approximate` (from `Chunk.precise`), and `onChunks`,
    called once after a change of chunks. It passes `diffConfig: { scanLimit: 500, timeout: 1000 }`
    and `mergeControls: false`, and the merge colours and the unified view's strike-through come
    from the site theme;
  - `textChunks(before, after)`, the same chunks without a view (for the patch in JSON mode), and
    `chunkPlace(chunks, side, head)`, which says whether a caret is inside a change and which
    comes after it.

  `Editor` has `setLanguage(language)` and `setLineWrapping(on)`, each a compartment, and the
  builder an `invisibles` option ([Sides](#sides)); only Diff turns it on.

- `@tools/json-core` holds `path.ts`, moved from the JSON app and exported from its index:
  `jsPath`, `jsonPointer` and `PathSegment`, now that a second app writes paths. `nodeAt` and
  `Located` stay in the JSON app, which imports the rest from there. It also holds `lines.ts`,
  moved from the JSON app (`positionAt`, `lineStarts`, `lineOf`), which Diff's patch uses to
  find the lines a change covers, and exports `utf8Length` from `print.ts`, which Diff uses to
  hold sides and pastes to the size cap and the draft to its limit.

## Tests

Pure logic, under `bun test`:

- `prefs`, `session`: missing, wrong-typed and unknown fields fall back to defaults; a draft of
  another version is refused; settings stored before Ignore read as nothing ignored.
- `line-compare`: each setting takes out only its own whitespace, and amount never equals none;
  CRLF against LF is no change once line endings are ignored; a real change among whitespace-only
  ones is the only chunk, in the texts' own offsets; added and removed lines at the start, middle
  and end; the final line break as a line ending; with nothing ignored, the same chunks as the diff
  view; past the cost cap, one change, said to be approximate.
- `notices`: each cause alone; several together, named in the fixed order; mixed line endings; NFC
  and NFD named only when each side is entirely that form; "No differences"; nothing said for a
  real difference.
- `patch`: the patch applies to Before and gives After, checked by a small applier in the test,
  including empty sides, no final line break on either side, CRLF lines and a change on the first
  and last lines; header and `@@` lines end in LF; file names with a space, a quote, a backslash
  or a control character written as git writes them.
- `json-compare`: key order ignored; `null` against missing; `1.0` = `1` = `1e0`, `-0` = `0`,
  `9007199254740993` ≠ `9007199254740992`; `"é"` = `"é"`; `NaN` against `null` equal; an item
  inserted at the front of an array is one addition; same-length runs of unpaired items paired by
  position, as changed or compared inside; unequal runs added and removed; arrays past the cost cap
  paired in order and marked approximate; the cap shared by every array of a comparison and
  counting the diff's trace; type changes; a root scalar labelled "(root)"; the last
  of a repeated key; deep nesting without overflow; spans pointing at the right text.
- `changes-list`: After's order with removals after their nearest kept sibling; "Showing 1,000 of
  N"; Copy changes as tab-separated lines.
- `files`: valid UTF-8 with and without a BOM, invalid bytes, a NUL, a UTF-16 BOM, the size cap,
  language from each extension.
- `header`: the media queries in `styles.css` hold `FOLD_VIEW` and `PHONE`.
- `@tools/json-core`'s `path` and `lines`: the tests moved with them from the JSON app;
  `utf8Length` against `TextEncoder`, lone surrogates included.
- `@tools/editor`'s `diff` under happy-dom: chunks for known texts; `next` / `previous` order and
  wrapping round at both ends; a layout switch keeping both texts, the selection, settings and undo
  history; the plain layout with no merge extensions; a CRLF Before kept exact in unified view;
  Before's edits re-compared in unified view; fold bars. The editor's own tests cover `invisibles`,
  `setLanguage` and `setLineWrapping`.

Browser (`tests/browser/diff.spec.ts`, Playwright): typing in both sides updates the counter, which
keeps its width; F7 and Alt-ArrowDown move through changes and are spoken; a fold bar opens from
the keyboard, and bars brought back by the setting are reachable too; a paste replacing a large
side's selection is allowed where adding it would pass the cap; Swap; the View menu's three choices, kept across a reload; unified at 390px with
Before's card; a reload restores the draft, and a draft of another version is refused and left
alone; a CRLF file against an LF one shows the line-ending notice and ␍; three dropped files are
refused, one dropped on After fills After, and a PNG is not text; undo and redo bring back the
file name; Ignore line endings on a CRLF and an LF file finds only the real change, re-compares as
typing pauses, steps through with Next, keeps the patch exact and is kept across a reload; JSON mode with reordered keys
reports no differences, Next walks the list, and switching back to Text keeps undo history; invalid
JSON shows its error and Open in JSON opens JSON on that text; Almost JSON in the heading; the
header's levels at each measured width, one row with no sideways scroll down to 320px; axe in both
themes.

## Scope boundaries

Diff compares two local texts. Out of scope: folders and more than two files, three-way merge and
conflict resolution, Git or any repository, hosted review and comments, binary and image
comparison, encodings other than UTF-8, word-processor and PDF documents, and structural
comparison of anything but JSON. Text and JSON are separate modes, and neither rewrites the inputs.

## Decisions

- **Structural JSON ships with text comparison.** It is what Diff offers that a generic diff does
  not, `@tools/json-core` already parses with positions, and the comparison is pure logic that is
  cheap to test. Holding it back would ship a weaker app for little saving.
- **JSON changes are shown in the source as written, plus a list, not as a diff of reformatted
  text.** Sorting and reformatting both sides would align nicely but would rewrite what the person
  sees and show number spellings as changes; the parser's spans place each change in the original
  instead. On narrow screens the panes stack and the list carries the detail.
- **Numbers by exact value, strings decoded.** JSON mode answers "do these mean the same"; how they
  are written is Text mode's question. Exactness beyond `JSON.parse` is the point of `json-core`.
- **Almost-JSON is accepted, invalid JSON is not.** Comments and trailing commas carry no meaning,
  so config files compare; a parse error stops the comparison rather than half-comparing. `NaN`
  and `Infinity` compare as the `null` the parser makes of them, and the heading says so.
- **`@codemirror/merge`, not the app's own aligned editors.** It already aligns, collapses, syncs
  scroll and marks inline changes, at about 18 KiB.
- **No lazy loading.** The merge view is the first thing shown, and lazy chunks are precached
  regardless.
- **Before / After, not Left / Right**, because unified view has no left or right.
- **Exact editors.** Without them CodeMirror would turn CRLF into LF and Copy would change the text.
- **Ignore compares in the plain layout, with its own line diff.** `@codemirror/merge` maps
  positions across unchanged text by equal offsets on both sides and re-diffs slices of about
  1,000 characters round each edit, so a comparison that ignored whitespace (its `override`) would
  cut the slices in the wrong places after an edit, once equal lines differ in length, and show
  false changes; nothing public recomputes the chunks short of making the views again. Comparing
  the whole texts on each pause, as JSON mode does, is always right, at the cost of alignment and
  Fold unchanged while it is on. The patch stays exact.
- **Notices name every cause, in a fixed order, from the texts.** One sentence covers a file that
  differs in its BOM and its line endings at once, and working from the texts rather than the view
  keeps `lib/notices.ts` pure.
- **The diff view lives in `@tools/editor`, behind a subpath.** The merge views get the same
  `Editor` API from one builder, apps that do not compare never bundle `@codemirror/merge`, and
  re-creating views with the history state lets every layout change, the plain one included, keep
  undo.
- **The same `Editor` objects in every layout.** The app keeps one `before` and one `after` and
  never re-binds them when the layout changes; settings (colours, indent, gutter, read-only, wrap)
  are carried across, while marks, highlights and errors are the app's to set again, since JSON
  mode sets them and Text mode does not want them.
- **Invisible spaces drawn in Diff only.** No-break and zero-width characters are exactly the
  differences Diff must show; other apps keep CodeMirror's defaults, and U+200D stays undrawn so
  emoji are not broken apart.
- **The new `Editor` API costs other apps a little.** `setLanguage`, `setLineWrapping`, the wrap
  compartment and the `invisibles` option add 0.2–0.3 KiB gzipped to JSON, JWT, Codec, Digests and
  SVG. That is the price of one `Editor` for every app rather than a second one for Diff; all stay
  within their budgets, and none was raised.
- **A git-style patch with one name.** `a/` and `b/` with the same name let both `git apply` and
  `patch` apply it to that file; the view's chunks are the real differences, so the patch is
  always correct, if not always minimal. In JSON mode and with Ignore on, the patch is of the
  texts, from `textChunks`: a patch of meaning would need JSON Patch (Later), and one without the
  whitespace would not give After.
- **Previous / Next written in the wrapper.** The package's `goToNextChunk` moves one editor's
  cursor only; the wrapper selects in both sides, wraps round, and adds Alt-arrow keys because
  Firefox takes F7. In JSON mode they follow the Changes list, which is what the person reads.
- **Fold unchanged as the package does it.** `collapseUnchanged` is used as it is, described as it
  behaves, and its bars made reachable by keyboard.
- **No pause in front of the text diff.** The package re-diffs only round each edit, which keeps
  typing quick on large texts, so the debounce the design left open was not needed.
- **JSON arrays paired by a bounded diff.** Trimming the common ends then a Myers diff over
  fingerprints finds insertions cheaply; the cost cap keeps huge, very different arrays responsive
  and says when pairing is approximate; same-length runs paired by position read as edits in
  place.
- **Paths written by `@tools/json-core`.** A second app writes paths, so they move to the shared
  package; locating nodes stays in the JSON app, which alone needs it.
- **Settings fold on a phone.** The cog goes into "⋯" so navigation, the theme switch and Help fit
  one row; widths are measured on the built app, not guessed.
- **A narrower counter on a phone.** At 11.5ch the phone row needed 330px; at 9ch, with "No
  changes" on two lines, it is 315px and fits 320px without shrinking a button or a gap.
- **"⋯" built once.** Its sections are in the page and shown by the same media queries that hide
  their controls, rather than moved by script, so it is right before any script runs.
- **Unified view styled by the site.** The package draws no strike-through, so the theme adds it;
  the 2,000-line cap keeps one huge removal from swamping the view.
- **Before's card folds when Before is filled, not typed into.** Opening unified view, opening a
  file into Before, Swap, or restoring both sides leaves After's merged view the room; typing never moves
  the card, and an empty Before is never folded away.
- **The theme switch through `bindToolHelp`.** It already calls `bindThemeToggle`; wiring it twice
  would bind the button twice.
- **One size cap for every way in.** Pasting bypasses the file check, so the 10 MiB cap is applied
  to pastes as well; budgets are given in KiB, as the build measures them.
- **Errors where they happened.** A refused file is named in its side's heading, which keeps it
  until that side changes; only what concerns both sides (three files dropped, a draft of another
  version) goes in the alert above them.
- **Open in JSON refuses rather than truncates.** The JSON app's draft holds 2 MB; a larger side
  writes nothing and says to download it instead.
- **Preferences never fail; only the draft fails closed.** A missing or unknown preference has a
  harmless default, while a draft of another version could hold anything; it is left in place, not
  overwritten, until the person clears it.
- **A View menu with Automatic.** Two buttons could leave width-decides but never return to it;
  the path style is a choice of two, so menu items with `aria-checked`, not a switch.
- **Live regions that speak when asked.** Navigation announces the change it reached through a
  region of its own, since the counter changes as you type; the status line waits for typing to
  pause, so a screen reader is not interrupted at every key.
- **Character diff grouped into lines.** That is what the merge package does, so the description
  says so rather than "line by line".
- **Open details decided before the build.** List order, the 1,000 cap, dropping, language
  detection, Copy changes, wrap on a phone, when Before's card folds and the Changes card in Text
  mode were written down so the build did not guess.
- **Tests follow the design.** Patches are checked by applying them rather than by matching
  `diff -u` byte for byte, which differs on ambiguous diffs.
- **Unified by width until chosen**, like the theme: a sensible start on a phone, then the person's
  choice wherever they are, and Automatic to go back.
- **A unified diff to copy, not JSON Patch.** The patch format is standard and simple to get right;
  JSON Patch's shifting array indices need their own care (Later).
- **No share links.** The texts are often private and large.

## Later

- **Compare from other apps**: JSON's "Compare with opened" (the document as opened against as
  edited) and the SVG app comparing a drawing's SVG with its last export, through the draft above.
- **Apply a change across**: copy a change from one side to the other (the merge view's revert
  controls), short of a full merge editor.
- **JSON Patch** (RFC 6902) out of JSON mode, and a JSON mode option to treat arrays as unordered
  sets.
- **Word-level changes** for prose, where a reflowed paragraph shows as every line changed.
- **Ignore case**, and ignoring lines that match a pattern (timestamps in logs).
- **XML and SVG structural comparison**, ignoring attribute order.
- **Keeping marks across a layout change** in `@tools/editor/diff`, should a second app need it.
