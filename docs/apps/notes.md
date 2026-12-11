# Notes

Not built yet. Status and build order are on the [roadmap](../README.md).

Purpose: write Markdown and keep a small collection of notes in this browser. A note is a title
and its Markdown text; the app edits it, shows it rendered, finds it again, and moves it in and out
as plain `.md` files. It is local notes, not a knowledge base: no folders, links between notes,
sync or attachments.

Name **Notes**, slug `notes`, page title "Notes". Catalog blurb: "Write Markdown and keep a small
collection of notes in this browser, with a live preview, search and `.md` export." The catalog
entry has `art: true` (`apps/notes/public/art.svg`), `status: "beta"` and `listed: true`; its
`jsBudget` and `compactHeader` come from the measured build.

## Screen

The header holds, after the catalog's "‹ Tools Notes": **List** (icon `sidebar`; shows or hides
the note list), **New note** (`plus`), and the view as one `.ui-seg` control, **Edit | Split |
Preview** (`edit`, `columns`, `eye`). At the end sit the Settings cog (a `.ui-menu`), the theme
switch and Help (a `.ui-dock`, as in every app).

- **Settings** holds what applies to the whole app: **Sort** (Changed, Created, Title), **Show
  images from the web** (a `.ui-switch`), and the storage line ([Storage](#storage)).
- **List** on the left, 280px wide: a search field, a **Notes** menu (Import, Export all), then
  one row per note: its title, when it was changed, and a line of its text. The open note is
  marked (`aria-current`). Its footer says when the notes were last exported ("Last export
  2026-11-02", or "Never exported").
- **Note** fills the rest: a title field (a one-line textarea, as in Tasks, so phone keyboards
  show no autofill bar) with a "⋯" note menu at its end, then the editor, the preview or both side
  by side, and a status line: words, characters, and the save state.

Edit shows the editor alone, Preview the rendered note alone, Split both, the preview following
the editor's scroll. A new note opens in Edit whatever the view, since there is nothing to preview.

### Widths

The header was measured on the built app, with the beta badge in place. With "‹ Tools Notes" in
full it needs 500px beside the list and 467px with the drawer, so it never forces the 760 and 600
breakpoints: those are the room the note needs, beside a 280px list and under the drawer. The phone
bar needs 296px on a note and 216px on the list. `lib/layout.ts` names the widths, and a test keeps
styles.css in step with it.

- From 760px the list sits beside the note, unless List hid it (remembered in the prefs).
- Between 600 and 760px the list is a drawer over the note, opened by List. Choosing a note,
  Escape or a tap outside closes it, and focus returns to List.
- Split is offered while the note area is at least 760px wide, tested with a container query on
  the note area, not the window. Below that the control is **Edit | Preview**, and a chosen Split
  shows as Edit until there is room again.
- "‹ Tools Notes" reduces to "‹" at the catalog's `compactHeader`, never below the phone
  breakpoint, since the phone bar starts with "‹" alone. The words fit every wider layout, so it is
  599: they go with the phone layout.
- The phone layout, below 600px, shows one screen at a time. The list is the first screen; opening
  a note pushes a history entry, so the browser's Back returns to the list, as does List. The view
  control becomes one **Preview** toggle button (`aria-pressed`), and the Settings cog folds into a
  "⋯" menu. The bar reads ‹, List, New note, Preview, ⋯, theme, Help, and fits 320px on one row.
  On the list screen, List and Preview are hidden. An existing note opens in the last view chosen
  on the phone (Edit or Preview, kept in the prefs); a new note opens in Edit.

## Notes

- A note has an ID, a title, its text, when it was created and changed, and a revision number.
  The title is separate from the text, so renaming never edits the Markdown. Two notes may share a
  title. Titles are capped at 200 characters: the field stops there, and an imported title is cut.
  A note with no title is listed by its first line of text, with Markdown markers taken off,
  muted, and "Untitled" when that is empty too.
- **New note** (or Mod-Alt-N) opens an empty note with the title field focused. It is stored on
  its first keystroke; a new note left with no title and no text is dropped, so a stray tap
  leaves nothing behind. The first visit shows an empty list that offers New note and Import.
- **Rename**: type in the title field. It is saved like the text.
- **Delete** is in the note menu and asks nothing. The list moves to the next note and a bar at
  the bottom says "Deleted “Shopping”" with **Undo**, which puts the note back exactly, ID and
  dates included. The bar stays until another delete, an import, or the tab closing: there is no
  timer to beat.
- The note menu also holds **Download .md**, **Copy Markdown** and **Copy formatted**: the preview
  as `text/html` with the Markdown as `text/plain`, through `ClipboardItem`. In the copy, an image
  from the web keeps its remote `src` only while Show images is on; otherwise it is the
  placeholder's text. The item is hidden where the browser has no `ClipboardItem`.

### Saving

The text is saved when typing pauses for 500ms (`debounce`), and at once when the note changes,
the window loses focus, the page is hidden (`visibilitychange`, `pagehide`) or Mod-S is pressed.
The status line says **Saved**, **Saving…** or, when the store refuses, **Not saved** with the
reason ("Storage is full", "Storage is not available") as an alert, a **Retry** button and
**Download .md**. Every later change retries. Until a save succeeds, the unsaved title and text are
also kept in the tab's draft (`writeDraft`), so a reload or crash restores them and saves again. A
draft over the 2 MB limit keeps only the note's ID and base `rev`, and the status line adds "Not
kept in this tab".

### Search

The search field (Mod-K) narrows the list as typing pauses for 150ms. Every word typed must appear
in the title or text, ignoring case and accents. Notes folds text its own way: NFD, combining marks
removed, lower-cased, with a map from each folded offset back to the original text, so a snippet
and the marks land on the real characters. A row then shows the text around the first match with
the words marked. Opening a note from a search marks the matches in the editor (`setMarks`) and
selects the first; editing or Escape clears them. Escape in an empty field returns to the note.

Sort, chosen in Settings and kept in the prefs, is **Changed** (newest first, the default),
**Created** or **Title** (A–Z, `localeCompare` with numeric order). Rows show the time for today's
notes (`14:05`, `hourCycle: "h23"`) and the date otherwise (`2026-11-02`).

### Keys

Mod-K search, Mod-Alt-N new note, Mod-E switch between Edit and Preview, Mod-S save now (and
keep the browser's Save page dialog away), Mod-B and Mod-I wrap the selection in `**` and `*`
(or remove them), Enter in a list item continues the list (`- `, `1. ` counting on, `- [ ] `) and
Enter on an empty item ends it, Backspace after a list or quote marker removes the marker. Escape
in the editor clears search marks. Help lists them.

Mod-Alt-N acts only when `event.key` is `n` or `N`. On Windows, AltGr arrives as Ctrl+Alt, so
checking the key code alone would catch someone typing `ń`.

## Markdown

The dialect is **CommonMark** with the GitHub additions people expect: tables, task lists (`[ ]`,
`[x]` and `[X]`), strikethrough and autolinks. The parser is `@lezer/markdown` with its `GFM`
extension (`Table`, `TaskList`, `Strikethrough`, `Autolink`) and the front matter extension below,
the same in the editor and the preview, so the editor's colours and the preview read the text
alike. Autolinks cover `www.`, `http://`, `https://` and bare email addresses (which link to
`mailto:`), with GFM's rules for trailing punctuation. Footnotes, maths, definition lists, emoji
shortcodes and wiki links are not supported; they show as the text typed.

Where the preview departs from CommonMark and GFM:

- Raw HTML is shown as text (below).
- Only a subset of named entities is decoded (below).
- Strikethrough takes `~~` only; GFM also allows a single `~`.
- The parser does not resolve references, so a reference link whose label has no definition is
  shown as its literal text, and text around it may parse as if it were a link.
- The parse tree does not say whether a list is tight or loose; `render.ts` decides it from blank
  lines between and inside items, by CommonMark's rule.

The preview is built from the parse tree with `document.createElement` and `textContent`. It
never assigns `innerHTML` and never copies an attribute from the text except through the rules
below, so no text can produce markup the app did not intend.

- **Raw HTML** (blocks and inline tags) is shown as its source, in the muted code style, and is
  never parsed. HTML comments are left out.
- **Entities**: numeric ones (`&#233;`, `&#xE9;`) and a short list of named ones (`amp`, `lt`,
  `gt`, `quot`, `apos`, `nbsp`, `copy`, `reg`, `trade`, `hellip`, `mdash`, `ndash`, `laquo`,
  `raquo`, `lsquo`, `rsquo`, `ldquo`, `rdquo`, `deg`, `times`, `middot`, `bull`, `euro`, `pound`)
  are decoded. Others stay as typed: the full HTML table would weigh more than the renderer.
- **Links** go through one function, `safeHref`, for inline, reference and autolinks alike
  (`<scheme:…>` included). It decodes backslash escapes and entities in the destination and title
  first, then parses the destination with `new URL`; a relative one is not a link. It allows the
  protocols `http:`, `https:` and `mailto:`, or a destination starting with `#`, and sets `href`
  to exactly the string it checked. Allowed links open with `target="_blank" rel="noopener
noreferrer"`; a `#fragment` scrolls the preview to the heading with that ID. Anything else
  (`javascript:`, `data:`, `file:`, relative paths) is shown as the link's text with its
  destination in a tooltip, not as a link. Reference links resolve from their definitions, matched
  case-insensitively, as CommonMark says.
- **Images** load only from `https:` (and `http:`), with `referrerpolicy="no-referrer"` and
  `loading="lazy"`, and only once **Show images from the web** is on in Settings; it starts off,
  since loading one tells its server the note was opened. Off, an image is a box with its alt text
  and the host, linking to the address. `data:image/png`, `jpeg`, `gif`, `webp` and `avif` are
  shown always: they are already in the note.
- **Headings** get IDs from their text, slugged as GitHub does (lowercase; letters, numbers, `-`
  and `_` kept; spaces to `-`; repeats get `-1`, `-2`), prefixed `user-content-`, so a heading
  can never take the ID of one of the app's own elements. A `#frag` link scrolls to
  `user-content-frag`.
- **Task lists** render as checkboxes labelled by their item. Ticking one first re-renders the
  preview if it is behind the text, then checks that the text at the item's offset is `[ ]`, `[x]`
  or `[X]`. If it is, it changes to `[x]` (or back to `[ ]`) as one undo step and saves; if not,
  nothing is written.
- **Code** blocks are shown as written, without syntax colours. A fence's info string is kept as a
  `data-lang` attribute only.
- **Front matter**: a `---` first line, up to the next `---` line, is shown as a muted block, not
  as a rule and heading. Only `---` closes it. It is a block extension to `@lezer/markdown`, so
  the editor colours it the way the preview shows it. It stays part of the text.
- Tables keep their column alignment.

The preview re-renders when typing pauses for 300ms. A note over 1,000,000 characters waits for a
1s pause and the status line says "Large note". Over 5,000,000 characters the preview waits for a
**Refresh** button. The editor is CodeMirror, so a large note edits smoothly.

## Storage

Notes are kept in IndexedDB, database `tools-notes`, store `notes`, one record per note, keyed by
`note.id`, opened through `openStore` from `@tools/ui`:

```ts
interface NoteRecord {
  id: string;
  title: string;
  text: string;
  created: number;
  updated: number;
  rev: number;
}

interface StoredRecord {
  v: number; // STORED_VERSION, 1
  note: NoteRecord;
}
```

Times are milliseconds since 1970. Text is kept with `\n` line ends. The whole collection is read
at start, since search needs every text; a collection of a few thousand notes is a few MB. The
app calls `navigator.storage.persist()`. The storage line in Settings says "This site stores 4.2
MB" (`navigator.storage.estimate()`, which counts the whole site, not this app), the notes' own
total as the sum of their text sizes, and whether the browser keeps it under pressure.

Each save is one read-write transaction: it reads the record and writes only if its `rev` is the
one this tab last loaded, writing `rev + 1`. Then it tells the other tabs on `BroadcastChannel`
`tools-notes`. The message carries no data, as in Tasks: on it a tab reloads every note and
compares each `rev` with the one it holds. A tab also reloads when shown again or restored from
the back-forward cache.

- A tab with no unsaved edits to the note that changed shows the new text at once
  (`setText(…, "sync")`, so the caret and scroll stay put) and reorders its list.
- A tab whose save finds a newer `rev` saves nothing and shows a bar: "Changed in another tab",
  with **Keep mine** (save over it), **Use theirs** (load it, dropping this tab's edits) and
  **Save mine as a copy** (a new note titled "… (copy)", the other one loaded here).
- A note deleted in another tab while open here shows "Deleted in another tab", with **Keep it**
  (stored again) and **Close**.

`tools.notes.prefs` in localStorage keeps, read field by field with a default for anything missing
or unknown: `sort` (`"changed"`, `"created"`, `"title"`; default `"changed"`), `view` (`"edit"`,
`"split"`, `"preview"`; default `"split"`, the view a new tab opens with), `phoneView` (`"edit"`,
`"preview"`; default `"edit"`, the view an existing note opens in on the phone), `list` (shown or
not, default `true`), `images` (default `false`), `lastNote` (the note a new tab opens) and
`lastExport` (`YYYY-MM-DD`). The tab's draft (`readDraft("notes", 1)`) keeps the open note's ID,
its base `rev`, the view, the search, and any unsaved title and text.

**Saved format.** The store fails closed on a record whose `v` is not `STORED_VERSION`, or that
does not read as a note. The manifest is only read by Import, so a manifest of an unknown version
is a named import problem, not a store failure. Until Notes is released there is no migration: the
failure screen tells the person to clear the app's storage. Once released, it follows Tasks: a
change to a note's shape bumps `STORED_VERSION` (and `FILE_VERSION` for the manifest) and reads the
previous one in `decodeRecords` and `parseImport` (`transfer.ts`); a newer version is refused.

### When storage fails

- **Cannot read what is stored** (a newer or unreadable record): `showStoreFailure` from
  `@tools/ui`, as Tasks shows it, naming each problem, with **Download what is stored** (the
  records as JSON, exactly as read, `notes-stored-YYYY-MM-DD.json`) and **Clear storage**, behind
  a confirm.
- **No IndexedDB at all** (blocked site data, some private windows): the app opens one note kept
  in the tab's draft, with a bar that stays: "This browser is not keeping notes. Download to keep
  this one." New note, Import and Export all are off.
- **A save refused** (quota, the store closed): the status line above. The text never leaves the
  screen because of it.

Private windows that do give IndexedDB lose it on closing, and the page cannot tell. Help says so.

## Import and export

- **Download .md** writes the note's text, `\n` line ends, UTF-8 without a BOM. The title is not
  added to the text.
- **Export all** writes `notes-YYYY-MM-DD.zip` (local date): one `.md` per note, named from its
  title, and `notes.json` beside them:

  ```json
  {
    "format": "tools-notes",
    "version": 1,
    "exported": "2026-12-08T09:30:00.000Z",
    "notes": [
      {
        "file": "Shopping.md",
        "title": "Shopping",
        "created": "2026-11-02T08:00:00.000Z",
        "updated": "2026-12-01T17:12:40.000Z"
      }
    ]
  }
  ```

  The `.md` files are exactly each note's text, so the backup opens anywhere without Notes. Entries
  are deflated with `CompressionStream("deflate-raw")`, or stored where the browser has none, with
  UTF-8 names (flag bit 11). It sets `lastExport`.

- **File names** come from the title (or its first line, or "Untitled"): characters
  `/ \ : * ? " < > |` and control characters removed, spaces collapsed, leading and trailing dots
  and spaces trimmed, cut to 100 code points without splitting a surrogate pair, then trimmed of
  dots and spaces again. Windows' reserved names (`CON`, `NUL`, `COM1`…) are given a trailing `_`,
  and repeats, compared ignoring case, are numbered "Shopping (2).md".
- **Import** (the Notes menu, or files dropped on the list) takes `.md`, `.markdown` and `.txt`
  files, several at once, and `.zip` files. A zip with a `notes.json` of this format restores
  titles and dates; a `.md` entry the manifest does not list is imported as a loose file and
  counted in the summary. Any other zip imports every Markdown or text entry at any depth, folders
  ignored. A loose file or an entry without the manifest takes its title from its name without the
  extension, and both its dates from its last-modified time: the file's, or the zip entry's (DOS
  local time, to 2 seconds). Text is decoded as strict UTF-8 (a BOM is dropped, CRLF and CR become
  `\n`).
- The zip reader takes names and sizes from the central directory, since entries written with a
  data descriptor (flag bit 3) leave them out of the local header. It inflates with
  `DecompressionStream("deflate-raw")`; where the browser has none, a deflated entry is a named
  problem.
- Import checks everything before adding anything, and adds all of it in one transaction or
  nothing, naming each problem (`showProblems`): a file that is not UTF-8, one over 10 MB, a zip
  using another compression or zip64, a deflated entry the browser cannot inflate, more than 100
  MB unpacked (it stops reading there), a manifest of an unknown version or one naming a missing
  file. Other entries are skipped and counted. Imported notes get new IDs, so importing twice gives
  two copies, and they keep their dates. A bar then says what happened ("Added 12 notes. Skipped 3
  files that are not Markdown.") and the first note added opens.

## Help

What is stored where and that it is not a backup; Export all and what is in the zip; the Markdown
supported and what the preview leaves out (raw HTML, scripts, unknown links); why images from the
web are off; what happens when two tabs edit one note; the keys.

## Privacy, offline and accessibility

Nothing leaves the device except images from the web once switched on, and links the person
follows. The app works offline like every tool (the site's service worker).

The list is a `<ul>` of buttons, reached by Tab and moved through with the arrow keys. The editor
is labelled with the note's title, the preview is a region named "Preview", and headings in it
are real headings. Save state is a polite live region; a failed save is an alert. The seg buttons
and the phone Preview toggle use `aria-pressed`, the image setting is a `.ui-switch`. Nothing
animates when reduced motion is asked for. An axe check runs on the list, an open note in each
view, the list drawer and the phone layout.

## Build

```
apps/notes/src/
  main.ts          boot, store failure (showStoreFailure) and no-storage screens
  app.ts           state, header, wiring; list drawer; phone history entries
  types.ts         NoteRecord
  format.ts        readNote: validates one note (pure)
  store.ts         openStore, records, decodeRecords, saveNote with the rev check (applySave,
                   pure), delete, restore, import, change messages
  prefs.ts         tools.notes.prefs, field by field
  list.ts          list rows, empty state, undo and import bars
  search.ts        fold with an offset map, match, snippet, sort (pure)
  note-pane.ts     title field, editor, status line, conflict bars
  words.ts         word and character counts (Intl.Segmenter, else whitespace)
  render.ts        Markdown tree → a plain node model with checked attributes; tight and loose
                   lists (pure)
  links.ts         safeHref, imageSource, heading IDs, entities (pure)
  preview.ts       node model → DOM, task ticks with the offset check, scroll following
  transfer.ts      .md and zip export, manifest, parseImport, filenames (pure)
  zip.ts           zip writing and reading (central directory, DOS times), CRC-32
  styles.css
```

**`@tools/editor`** gains Markdown on a subpath, `@tools/editor/markdown`, which `index.ts` does
not import, so JSON, JWT, Codec and Digests, close to their budgets, do not grow. Diff, built
first, adds `@tools/editor/diff` the same way. The subpath exports:

- `markdownLanguage`, passed to `createEditor` as its `language` option: `@lezer/markdown` with
  `GFM` (`Table`, `TaskList`, `Strikethrough`, `Autolink`) and the front matter block extension,
  both pinned exactly as ADR 003 allows, and a Markdown highlight style from the site's tokens
  (heading, emphasis, strong, link, URL, monospace, strikethrough, quote, list markers, processing
  marks). The existing `"syntax"` colours cover only JSON and XML tokens.
- The Markdown keys: emphasis (Mod-B, Mod-I), list continuation on Enter and removing markup on
  Backspace. The last two are `insertNewlineContinueMarkup` and `deleteMarkupBackward`. Measure
  first: if `@codemirror/lang-markdown`, pinned exactly and used only for those two commands, does
  not bring its HTML, CSS and JavaScript languages into the bundle after tree-shaking, use it;
  otherwise port the two commands (MIT, attributed in the file).
- `parseMarkdown(text)`, with the same extensions, returning a plain tree (`{ type, from, to,
children }` with Lezer's node names), so the app never imports `@lezer/*`.

`createEditor` itself gains options for prose: `gutter: false` (no line numbers and no fold
gutter), `lineWrapping: true` (already there), and `closeBrackets` naming the characters it closes,
which Notes sets to backtick, `(` and `[`, with no quotes. It also gains the offset at the top of
the view with an `onScroll` option, for the preview to follow.

**`@tools/ui`** takes what Notes would otherwise copy from Tasks, and Tasks switches to all of it
with its own wording. Tasks' tests and its browser test's dialog hook move with the code.

- `idb.ts`: `openStore({ name, version, upgrade, channel, openError })`, returning `{ writing,
request, announce, onChange, persist }`. Tasks passes its current database `tools-tasks`,
  version 1, store `projects` with key path `project.id`, and channel `tools-tasks`, so its stored
  data and versions do not change. `decodeRecords`, `applyChange`, `STORED_VERSION` and the
  failure type stay in each app.
- `dialogs.ts`: `askText`, `confirmAction`, `showProblems`, with shared `ui-dialog…` classes and a
  shared danger button class in place of `tasks-danger`, which Tasks' task editor also uses. The
  move fixes the field rule: it targets the `textarea`, since today `.tasks-dialog-field > input`
  matches nothing, so the 16px font and the invalid border never apply.
- `one-line.ts`: `bindOneLine` and `oneLineField`, with `composing` from Tasks' `keyboard.ts`.
- `store-failure.ts`: `showStoreFailure(container, { title, intro, problems, records, dumpName,
clear, onStop })` and `storedDump(records, prefix, now)`, from Tasks' `main.ts` and
  `transfer.ts`. It behaves as Tasks does today: Download what is stored, and Clear storage behind
  a confirm.
- `icons.ts` gains `sidebar` (List), `columns` (Split) and `eye` (Preview).

The comment in `apps/tasks/src/store.ts` saying there is no migration is fixed in the same change:
Tasks is released. The zip code stays in Notes until a second app needs it.

Budget: CodeMirror as the JSON app has it is about 120 KB gzipped, `@lezer/markdown` about 20 KB
and the app about 25 KB, so about 170 KB; `jsBudget` is set from the measured build. The editor
loads with the page: opening a note is the common first act.

**Tests** (`bun test`, happy-dom where needed): the app's own cases for each Markdown feature
supported and each deviation, not a vendored copy of the CommonMark or GFM spec examples (those
are CC BY-SA 4.0; the repo is MIT); tight and loose lists; front matter closed only by `---`;
heading IDs with the prefix, repeats and `#frag` links; autolinks with trailing punctuation and
email; `safeHref` over `java&#115;cript:`, `<javascript:x>`, `JAVASCRIPT:`, leading spaces and
control characters, and `data:` links; `<script>` and event attributes shown as text, quotes in
titles, image sources with the switch on and off; task ticks against stale and changed text;
`decodeRecords` and fail-closed; `applySave` over matching, stale and missing revisions; prefs
from missing, wrong and unknown fields; the draft over its limit; filenames (reserved names,
repeats, the 100-code-point cut with emoji and surrogate pairs); zip write then read giving the
same files, stored and deflated, with data descriptors and DOS times, a manifest with unlisted
`.md` files, and refusing zip64, other methods, deflate without `DecompressionStream` and
oversized content; import of CRLF, BOM and non-UTF-8 text; search across accents with offsets
mapped back; word counts; Mod-Alt-N against AltGr. In `@tools/ui`, the moved modules' tests, and
`openStore` with Tasks' name and versions. Playwright: the drawer between 600 and 760px, the phone
layout at 320px, Back from a note, two tabs editing one note, Tasks' dialogs, and axe.

## Decisions

- **Dialect: CommonMark + GFM tables, task lists, strikethrough and autolinks.** It is what
  people type and what GitHub and most editors show; footnotes and maths are rarer and would need
  their own parsing.
- **Parser: `@lezer/markdown` inside `@tools/editor`, not a renderer written here or a Markdown
  library.** The editor needs it for colours anyway, it is a CodeMirror project package as ADR 003
  allows, and CommonMark's lists and emphasis rules are too intricate to rewrite. A library such
  as markdown-it would be a second runtime dependency with its own ADR, producing HTML strings to
  sanitise.
- **Safety by construction.** Building DOM nodes from a tree, with raw HTML shown as text, leaves
  nothing to sanitise, instead of an allow-list over HTML strings that a missed case breaks.
- **Title separate from text.** Renaming does not edit the Markdown, a title maps cleanly to a
  file name, and an imported file keeps its name.
- **No folders or tags in the first release.** Search over every text finds a note in a small
  collection; folders put a tree on a phone screen. Tags are the first Later item.
- **Export all is a zip of `.md` files with a manifest,** not one JSON file: the backup stays
  readable without the app, and the manifest carries the version the saved-format rule asks for.
- **Revisions per note** rather than last-write-wins, since two tabs on one note would otherwise
  lose typing silently; a choice is asked only when both have edits.
- **Delete with an undo bar, no trash.** A trash is a second list to manage; the bar covers the
  mistaken tap, and an export covers the rest.
- **Images from the web off by default**, because a remote image reports each opening of the note.
- **Markdown on a subpath, `@tools/editor/markdown`.** Apps near their budgets (JSON, JWT, Codec,
  Digests) import only `index.ts` and do not grow; Diff's `@tools/editor/diff` follows the same
  pattern.
- **A Markdown highlight style in the package.** The `syntax` colours know only JSON and XML
  tokens; the Markdown style uses the site's tokens so both themes work.
- **Prose options on `createEditor`.** Line numbers and a fold gutter are noise beside prose,
  lines must wrap, and auto-closed quotes get in the way of apostrophes, so only backtick, `(` and
  `[` close.
- **Measure `@codemirror/lang-markdown` before using it.** Its two commands are worth reusing if
  tree-shaking drops its HTML, CSS and JavaScript languages; if not, porting two MIT commands is
  cheaper than the weight.
- **Front matter as a Lezer block extension, closed only by `---`.** One extension used by the
  editor and `parseMarkdown` keeps colours and preview in agreement; `...` as a closer is a YAML
  detail people rarely mean.
- **The IndexedDB, dialog, one-line and failure-screen code moves to `@tools/ui`.** Notes is the
  second app to need it, so it moves rather than being copied; Tasks keeps its database name,
  versions and channel, so nothing stored changes, and each app keeps its own record decoding.
- **Notes folds text for search itself, with an offset map.** Snippets and editor marks need
  positions in the original text, which `Intl.Collator`, as Tasks uses for tags, does not give.
- **Heading IDs prefixed `user-content-`.** A note's heading can then never take the ID of the
  app's own elements, as on GitHub.
- **Deviations from CommonMark and GFM stated in the body; tests are the app's own.** People read
  the Markdown section, not the tests; the spec examples are CC BY-SA 4.0 and the repo is MIT.
- **Link checks decode first and set `href` to what was checked.** Checking a string other than
  the one used is how `java&#115;cript:` gets through; `new URL` and an allow-list leave no parsing
  of our own to get wrong.
- **Imports keep their dates, and the first added note opens.** A restored backup should sort as
  it was; the summary bar says what arrived and opening the first shows where.
- **A draft over 2 MB keeps only the note's ID and `rev`.** The tab still reopens the right note,
  and the status line says the text is not kept rather than failing quietly.
- **The list beside the note from 760px, a drawer from 600px, Split by a container query.**
  Whether Split fits depends on the note area, not the window, and every figure is measured on
  the build rather than guessed.
- **Task ticks check the text before writing.** A preview behind the text could otherwise write
  `[x]` over whatever now sits at that offset.
- **"This site stores X".** `navigator.storage.estimate()` counts the whole origin, so it is named
  as such, beside the notes' own total.
- **Mod-Alt-N checks `event.key`.** AltGr is Ctrl+Alt on Windows, so a key-code check would
  swallow `ń`.
- **Header icons in `@tools/ui`.** `sidebar`, `columns` and `eye` join `icons.ts`, as every icon
  does, rather than being drawn in the app.
- **Sort, Show images and the storage line in Settings.** They apply to the whole app, which is
  what the Settings cog is for; the Notes menu keeps Import and Export all.
- **The store fails closed; the manifest is import-only.** An unreadable record stops the app with
  the failure screen, while an unknown manifest version is just a named import problem; one name,
  `parseImport`, reads it.
- **The zip reader trusts the central directory.** Data descriptors are common,
  `DecompressionStream` is not everywhere, DOS times are local to 2 seconds, and unlisted `.md`
  files in a manifest zip are kept rather than dropped.
- **File names cut by code point; titles capped at 200.** Cutting mid-pair makes an invalid name,
  and the trim runs again because the cut can expose dots or spaces.
- **Change messages carry no data.** A tab reloads every note and compares `rev`, so the message
  format Tasks relies on does not change.
- **`NoteRecord`, not `Note`.** `@tools/editor` already exports `Note`.
- **Copy formatted follows Show images.** A copy should not load remote images the preview does
  not; without `ClipboardItem` the item is hidden rather than failing.
- **A Refresh button above 5,000,000 characters.** Past that, re-rendering after every pause would
  make typing stall.
- **A phone opens a note in its last view.** Someone reading on the phone keeps reading; a new
  note has nothing to preview, so it opens in Edit.
- **Catalog: `art: true`, `status: "beta"`, `listed: true`.** It is listed from the start as a
  beta, and its budget comes from the measured build.

## Scope boundaries

One device and one person. Out of scope: sync, sharing, accounts, collaboration, plugins,
rich-text editing, attachments and an image library, links between notes, a device folder
(File System Access), and publishing.

## Later

- Tags on notes, with a filter in the list, as in Tasks.
- Find and replace within a note.
- Pinned notes at the top of the list.
- Syntax colours in the preview's code blocks, from `@tools/editor`'s languages.
- Print, through the preview and a print stylesheet.
- Links between notes (`[[Title]]`), if the collection grows into needing them.
