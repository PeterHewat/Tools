# Diff

Not built yet. Status and build order are on the [roadmap](../README.md).

Compare two texts or JSON documents, with clear changes and navigation.

Diff is for the moments when two versions of something are at hand and the question is what
changed: a config file before and after an edit, two API responses, an SVG exported today and last
week, a paragraph someone rewrote. Both sides are pasted, typed, opened or dropped, stay editable,
and the comparison follows every edit. Nothing leaves the page, and it works offline.

Catalog entry: slug `diff`, name "Diff", no `title` (the name is not an abbreviation), tags
`diff`, `compare`, `text`, `json`, `developer`. The blurb is the roadmap's purpose line.

## Sides

The two sides are **Before** and **After**. Text only in Before is removed (red), text only in
After is added (green), and a line changed in place shows both with the changed characters marked
within it. The names say which way the change goes in every layout, which "left" and "right" would
not once the view is unified.

Each side is an editor from `@tools/editor` in `exact` mode: only `\n` breaks a line, a `\r` stays
a character and is drawn as ␍, and invisible characters (a byte-order mark, zero-width and
non-breaking spaces, control characters) are drawn as symbols. That is what lets Copy and Download
give back exactly what came in, and lets a difference nobody can see still be shown. Colours follow
the content: JSON gets the JSON syntax, XML and SVG the XML syntax, anything else stays plain. The
language is chosen from the file's extension when one was opened, otherwise from the first
non-space character (`{` or `[` is JSON, `<` is XML).

Each side's heading row (`.ui-row` above its editor) holds its name, the file name once one is
opened, its line count, and its own buttons: **Open** (`pickFiles`), **Copy** (`copyText`),
**Download** (`downloadText`, named after the opened file or `before.txt` / `after.txt`) and
**Clear**. A file dropped on a side's editor (`onFileDrop`) replaces that side. Two files dropped
at once anywhere on the page fill Before and After in the order the browser gives them. Opening,
dropping and clearing are one undo step in that editor (`setText(text, "edit")`).

Files are read as UTF-8 with `textFromBytes` from `@tools/bytes` (fatal, byte-order mark kept). A
file that is not valid UTF-8 or holds a NUL byte is refused for that side, which keeps its text:
"photo.png is not text: Diff compares UTF-8 text." A file starting with a UTF-16 byte-order mark
says so by name. A file over 10 MiB is refused before it is read.

**Swap** in the header exchanges the two sides, texts and file names together.

## Text mode

Text mode, which a new tab opens on, compares the texts line by line and marks the changed
characters inside changed lines. It is `@codemirror/merge`, reached only through the
`createDiffView` wrapper in `@tools/editor` ([below](#packages)). Both sides scroll together.

- **Side by side** puts Before and After next to each other, aligned, with spacers where one side
  has lines the other lacks. Both are editable.
- **Unified** shows one editor holding After, with Before's removed lines between its lines,
  struck through. After is edited there. Before is edited in its own card above, which folds to
  its heading row ("Before · notes.txt · 120 lines") and starts folded once both sides hold text.

Until the View control in the header is pressed, the width decides: side by side from 720px,
unified below, re-decided as the window is resized. Once pressed, the choice is kept
(`tools.diff.prefs`) and holds at every width; on a phone, side by side still works, half the width
each, with long lines wrapped.

**Fold unchanged** (Settings, on by default) collapses each run of unchanged lines of four or more
to a bar naming how many lines it hides, leaving three lines of context beside each change.
Pressing the bar opens it.

**Previous** and **Next** in the header move to the change before or after the caret, selecting it
in both sides and scrolling it into view; between them a counter reads "3 of 12". F7 and Shift-F7
do the same from anywhere on the page, as in other diff editors. With no changes, both buttons are
disabled and the counter reads "No changes".

**Copy diff** and **Download diff** (in a "⋯ diff" menu on After's heading row) give the
comparison as a unified diff in the format `diff -u` and `git apply` read: `--- before.txt`,
`+++ after.txt`, `@@` hunks with three lines of context, and `\ No newline at end of file` where a
side does not end in a line break. Download names it `before.txt.diff` after Before's file name.
Line endings inside it are each line's own, so a CRLF file gives a CRLF patch. It is written from
the texts as they are, never with an Ignore setting applied: a patch that left out real changes
would not apply.

### What counts as a difference

By default every character counts, line endings included. Settings has three Ignore switches, all
off by default and kept in the preferences:

- **Line endings**: CRLF, LF and a lone CR are the same line break.
- **Trailing whitespace**: spaces and tabs before a line break or the end of the text.
- **Amount of whitespace**: a run of spaces and tabs inside a line equals any other run, but not
  none; indentation counts as a run.

What an Ignore setting hides is not shown as a change and does not count, but stays in the texts,
in Copy, in Download and in the patch. The status line says what is being ignored ("12 changes,
ignoring line endings").

The status line below the sides (a polite live region) also explains differences that are hard to
see. When nothing else differs it names the cause and offers the switch that hides it:

- "Only line endings differ: Before uses CRLF, After LF." with **Ignore line endings**.
- "Only trailing whitespace differs." with **Ignore trailing whitespace**.
- "Only the byte-order mark differs: Before starts with one."
- "Only the final line break differs: After ends with one."
- "Same text in a different Unicode form (NFC and NFD)": the characters look alike but are
  encoded differently; there is no switch, since that is a real difference in the bytes.
- "No differences" when the texts are identical, and "No differences, ignoring line endings" when
  an Ignore setting is all that makes them equal.

When both sides are JSON objects or arrays and they differ, the status line adds "Both sides are
JSON." with **Compare as JSON**.

## JSON mode

JSON mode compares what two documents mean, not how they are written. Object keys may come in any
order; array items keep theirs. A key missing on one side is added or removed, never the same as
`null`. Numbers are compared as exact decimals without rounding: `1.0`, `1` and `1e0` are equal,
`0` and `-0` are equal, and `9007199254740993` differs from `9007199254740992`, which
`JSON.parse` would make equal. Strings are compared decoded, so `"\u00e9"` equals `"é"`. Text
mode remains the way to see how two documents are written.

Both sides are parsed with `parse` from `@tools/json-core`. Almost-JSON (comments, trailing commas,
single quotes, the rest of the repairs the JSON app fixes) is compared as the JSON it stands for,
and the side's heading says so: "Almost JSON: 2 comments". A repeated key keeps its last value, as
`JSON.parse` does, and the heading names it: "Key "id" repeated at line 14; the last one counts". A
side that does not parse shows the parser's message underlined at its place (`setError`) and
compares nothing, rather than comparing whatever came before the error; its heading offers **Open
in JSON**, which opens the [JSON app](json.md) on that side's text to fix it. Editing the inputs
never rewrites them: JSON mode neither formats nor sorts.

### How changes are found

A change is **added** (only in After), **removed** (only in Before) or **changed** (both have a
value at that path and they differ, including a change of type). Objects are matched by key.
Arrays are matched in order: items equal on both sides are paired by a longest common subsequence
over their fingerprints, so an item inserted at the front is one addition rather than every item
changed. Within each run of unpaired items, items are paired in order while both are objects or
both arrays, and compared inside; the rest are added or removed whole. A value added or removed is
one change however much it holds. Fingerprints are hashes of each value's meaning, computed bottom
up and confirmed by a full comparison when two match. Both walks use an explicit stack, as the
parser does, so nesting as deep as `JSON.parse` accepts cannot overflow the call stack.

### Showing them

The two sides stay as written, in the same panes as Text mode's side by side but not aligned, since
key order may differ. Each change is highlighted where it is (`setHighlights`): a removed value or
member in Before, an added one in After, a changed value in both. Below the panes, the **Changes**
card lists every change in document order of After (of Before for removals): its path, its kind,
and the two values on one line each, a scalar as written and a container summarised ("object, 4
keys"). The list shows the first 1,000 and says how many more there are.

Selecting a change in the list, or with Previous / Next / F7, selects its value in both sides
(`select` with `focus: false`) and marks its row (`aria-current`). Paths are written as the JSON
app writes them, `data.items[3].id` or, by the Settings choice, the JSON Pointer `/data/items/3/id`.
A path differs on each side when array items moved, and then both are given:
`items[3] → items[4]`. **Copy changes** on the card copies the list as text, one change a line.

The View control does not apply in JSON mode and is disabled; the panes are side by side from 720px
and stacked below, each about 40% of the window's height, with the Changes card after them.

## Screen

The header is one row: the build's "‹ Tools Diff", then **Text | JSON** (a `.ui-seg`), **Side by
side | Unified** (a `.ui-seg` of two icon buttons), **Swap**, then Previous, the counter and Next
as one `.ui-seg`. In `.ui-header-end`: the Settings cog (`.ui-menu`), the theme switch
(`bindThemeToggle`) and Help (`.ui-dock` with `bindToolHelp("diff")`).

Settings holds the three Ignore switches, Fold unchanged, Wrap long lines (on by default) and the
JSON path style (JavaScript / JSON Pointer). Every on-off setting is a `.ui-switch`.

The header collapses in levels, each at the width where the one before stops fitting, measured
when the app is built: first "‹ Tools Diff" reduces to "‹" (catalog `compactHeader`); then View and
Swap fold into a "⋯" menu; then the phone layout, where Text / JSON also folds into "⋯", leaving
"‹", Previous, the counter, Next, "⋯", the theme switch and Help on one row that never wraps.
Buttons keep their size at every width.

Help explains Before and After and the colours, Text and JSON mode and what JSON mode treats as
equal, each Ignore setting, the status-line notices, the keys, and that nothing is uploaded.

## Stored

- **Preferences**, `tools.diff.prefs` in localStorage, read field by field with a default for
  anything missing or unknown (`parsePrefs`, as in the JSON app): `view` (`"split"`, `"unified"`
  or absent while the width decides), `ignoreLineEndings`, `ignoreTrailing`, `ignoreWhitespace`,
  `foldUnchanged`, `wrap`, `paths` (`"js"` or `"pointer"`).
- **The tab's draft**, `readDraft` / `writeDraft("diff", 1, …)`, written as typing pauses
  (`debounce`) and as the page is left: `before`, `after`, `beforeName`, `afterName` and `mode`
  (`"text"` or `"json"`). Each field is read with a default, so another app can write only the two
  texts. Over 2 MB, the draft is dropped and after a reload the page says the texts were too large
  to keep and should be opened again, as the JSON app does. Which change was selected, folds and
  scroll are not kept.
- Nothing else: no history of comparisons, no share links (the texts are the point and would leave
  the page in the URL), no IndexedDB.

Diff is not released, so until it is, a change to either format fails closed and says to clear the
app's storage; from release the saved-format rules in `AGENTS.md` apply.

## Hand-offs

Another app opens Diff on two texts by writing its draft, `writeDraft("diff", 1, { before, after,
mode })`, and following a plain link to `../diff/`, as Codec and Digests open each other. No app
does so yet (see [Later](#later)). Diff hands off to JSON with **Open in JSON**, writing the JSON
app's draft (`{ text }`, version 1) for the tab.

## Accessibility and keys

Each editor is labelled ("Before", "After"). Changes are never colour alone: changed lines carry a
gutter marker, removed text in the unified view is struck through, and the Changes list names each
kind in words. The counter and the status line are polite live regions, so moving to a change
announces "Change 3 of 12: lines 40 to 42". F7 / Shift-F7 move between changes, Escape closes a
menu or Help and returns focus to its button, and every header control is reachable by Tab. The
merge view's colours come from the site's tokens in both themes, at contrast that passes the axe
check.

## Size and speed

Comparisons run on the main thread. The text diff uses `@codemirror/merge`'s own diff with its
`scanLimit` (500) and a 1-second `timeout`, past which it falls back to a faster, less exact
comparison; the wrapper times it, and the status line then says "Large and very different: changes
are approximate". The merge view re-compares as each edit lands; if that makes typing lag on
large texts, the wrapper defers it to a pause (`debounce`), to be measured when built. JSON mode
re-compares 300 ms after typing pauses. Sides are capped at 10 MiB each, the same order as the
largest files the editor is used with elsewhere.

Budget: `@tools/editor` is about 120 KB gzipped in each app that uses it; `@codemirror/merge`
adds about 18 KB (17.6 KB measured for 6.13.0's module alone); the app's own code and
`@tools/json-core` perhaps 15 KB. The catalog entry starts at `jsBudget: { entryGzip: 165,
totalGzip: 165 }`, then is set to the measured size with a little room. Nothing is lazy-loaded: the
merge view is what the first paint shows, and the JSON comparison is too small to be worth a chunk
(the service worker precaches every chunk anyway).

## Code

`apps/diff/src`:

- `main.ts`: wiring: header, sides, files, draft, hand-offs, the status line.
- `lib/prefs.ts`: `parsePrefs`, `readPrefs`, `writePrefs`.
- `lib/session.ts`: the draft's fields read with defaults, and written.
- `lib/files.ts`: reading a `File` for a side: size cap, UTF-8, NUL and UTF-16 checks, language
  from the extension.
- `lib/ignore.ts`: the Ignore settings as a diff function: normalises both texts with a map from
  each normalised offset back to the original, runs the editor's diff on them and maps the changes
  back, so highlights land on the real text.
- `lib/notices.ts`: what the status line says when only line endings, trailing whitespace, the
  byte-order mark, the final line break or the Unicode form differ.
- `lib/patch.ts`: the unified diff from the two texts and the view's line chunks.
- `lib/json-compare.ts`: the structural comparison over two `JsonNode` trees: exact decimals,
  decoded strings, fingerprints, array pairing; returns changes with paths and source spans on each
  side.
- `lib/changes-list.ts`: the Changes card and its selection.
- `lib/header.ts`: the collapse levels and the "⋯" menu.

### Packages

- `@tools/editor` gains `@codemirror/merge` at an exact pin and `diff-view.ts`, exporting
  `createDiffView(parent, options)`: two `Editor`s (`before`, `after`) with the existing API,
  `setLayout("split" | "unified")` keeping texts, selection and history, `setFoldUnchanged`,
  `setDiff(fn)` for the app's Ignore function, `next()` / `previous()`, `chunks` as plain
  `{ fromA, toA, fromB, toB }` objects, `approximate`, and an `onChunks` callback. It also exports
  `diffTexts(a, b)`, the merge package's diff with the limits above, for the app's Ignore function.
  `createEditor`'s extensions move into one builder that both use, and the merge colours come from
  the site theme. The editor description gets a line for it.
- `@tools/json-core` gains `path.ts`, moved from the JSON app: `jsPath`, `jsonPointer` and
  `PathSegment`, now that a second app writes paths. The JSON app imports them from there.

## Tests

Pure logic, under `bun test`:

- `prefs`, `session`: missing, wrong-typed and unknown fields fall back to defaults.
- `ignore`: CRLF against LF, trailing spaces and tabs, whitespace runs, a lone CR, mapped offsets
  never splitting a surrogate pair, and no change reported where only ignored characters differ.
- `notices`: each notice and its precedence; nothing said for a real difference.
- `patch`: fixed fixtures equal to `diff -u` output, including empty sides, no final line break on
  either side, CRLF lines and a change on the first and last lines; the patch applies to Before
  and gives After.
- `json-compare`: key order ignored; `null` against missing; `1.0` = `1` = `1e0`, `-0` = `0`,
  `9007199254740993` ≠ `9007199254740992`; `"\u00e9"` = `"é"`; an item inserted at the front of
  an array is one addition; type changes; a root scalar; the last of a repeated key; 100,000 levels
  of nesting without overflow; spans pointing at the right text.
- `files`: valid UTF-8 with and without a BOM, invalid bytes, a NUL, a UTF-16 BOM, the size cap.
- `@tools/editor`'s `diff-view` under happy-dom: chunks for known texts, `next` / `previous`
  order, layout switch keeping both texts.

Browser (`tests/browser/diff.spec.ts`, Playwright): typing in both sides updates the counter; F7
moves through changes; Swap; unified at 390px with Before's card; a reload restores the draft; a
CRLF file against an LF one shows the line-ending notice and its switch hides every change; JSON
mode with reordered keys reports no differences; invalid JSON shows its error and Open in JSON
opens JSON on that text; no horizontal scroll at 360px; axe in both themes.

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
  so config files compare; a parse error stops the comparison rather than half-comparing.
- **`@codemirror/merge`, not the app's own aligned editors.** It already aligns, collapses, syncs
  scroll and marks inline changes, at about 18 KB; its `diffConfig.override` lets the Ignore
  settings live in the app.
- **No lazy loading.** The merge view is the first thing shown, and lazy chunks are precached
  regardless.
- **Before / After, not Left / Right**, because unified view has no left or right.
- **Exact editors.** Without them CodeMirror would turn CRLF into LF and Copy would change the text.
- **Ignore settings default off, with notices.** Every character counts until the person says
  otherwise, and the notice makes an invisible difference visible and one press away from hidden.
- **Unified by width until chosen**, like the theme: a sensible start on a phone, then the person's
  choice wherever they are.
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
