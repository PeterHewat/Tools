# Notes

Not built yet. Status and build order are on the [roadmap](../README.md).

Purpose: write Markdown and keep a small collection of notes in this browser. A note is a title
and its Markdown text; the app edits it, shows it rendered, finds it again, and moves it in and out
as plain `.md` files. It is local notes, not a knowledge base: no folders, links between notes,
sync or attachments.

Name **Notes**, slug `notes`, page title "Notes". Catalog blurb: "Write Markdown and keep a small
collection of notes in this browser, with a live preview, search and `.md` export."

## Screen

The header holds, after the catalog's "‹ Tools Notes": **List** (shows or hides the note list),
**New note**, and the view as one `.ui-seg` control, **Edit | Split | Preview**. At the end sit the
Settings cog (a `.ui-menu`), the theme switch and Help (a `.ui-dock`, as in every app).

- **List** on the left, 280px wide: a search field, a **Notes** menu (sort, Import, Export all),
  then one row per note: its title, when it was changed, and a line of its text. The open note is
  marked (`aria-current`). Its footer says when the notes were last exported ("Last export
  2026-11-02", or "Never exported").
- **Note** fills the rest: a title field (a one-line textarea, as in Tasks, so phone keyboards
  show no autofill bar) with a "⋯" note menu at its end, then the editor, the preview or both side
  by side, and a status line: words, characters, and the save state.

Edit shows the editor alone, Preview the rendered note alone, Split both, the preview following
the editor's scroll. A new note opens in Edit whatever the view, since there is nothing to preview.

### Widths

Each level is where the one before stops fitting, measured once built; the figures are the design.

- The list stays beside the note from 760px up, unless List hid it (remembered in the prefs).
- Split is offered while the note area is at least 760px wide. Below that the control is
  **Edit | Preview**, and a chosen Split shows as Edit until there is room again.
- "‹ Tools Notes" reduces to "‹" at the catalog's `compactHeader` (about 520px).
- The phone layout, below 600px, shows one screen at a time. The list is the first screen; opening
  a note pushes a history entry, so the browser's Back returns to the list, as does List. The view
  control becomes one **Preview** toggle button (`aria-pressed`), and the Settings cog folds into a
  "⋯" menu. The bar reads ‹, List, New note, Preview, ⋯, theme, Help, and fits 320px on one row.
  On the list screen, List and Preview are hidden.

## Notes

- A note has an ID, a title, its text, when it was created and changed, and a revision number.
  The title is separate from the text, so renaming never edits the Markdown. Two notes may share a
  title. A note with no title is listed by its first line of text, with Markdown markers taken
  off, muted, and "Untitled" when that is empty too.
- **New note** (or Mod-Alt-N) opens an empty note with the title field focused. It is stored on
  its first keystroke; a new note left with no title and no text is dropped, so a stray tap
  leaves nothing behind. The first visit shows an empty list that offers New note and Import.
- **Rename**: type in the title field. It is saved like the text.
- **Delete** is in the note menu and asks nothing. The list moves to the next note and a bar at
  the bottom says "Deleted “Shopping”" with **Undo**, which puts the note back exactly, ID and
  dates included. The bar stays until another delete, an import, or the tab closing: there is no
  timer to beat.
- The note menu also holds **Download .md**, **Copy Markdown** and **Copy formatted** (the
  preview as `text/html` with the Markdown as `text/plain`, through `ClipboardItem` where the
  browser has it).

### Saving

The text is saved when typing pauses for 500ms (`debounce`), and at once when the note changes,
the window loses focus, the page is hidden (`visibilitychange`, `pagehide`) or Mod-S is pressed.
The status line says **Saved**, **Saving…** or, when the store refuses, **Not saved** with the
reason ("Storage is full", "Storage is not available") as an alert, a **Retry** button and
**Download .md**. Every later change retries. Until a save succeeds, the unsaved title and text are
also kept in the tab's draft (`writeDraft`), so a reload or crash restores them and saves again.

### Search and sort

The search field (Mod-K) narrows the list as typing pauses for 150ms. Every word typed must appear
in the title or text, ignoring case and accents (NFD with marks removed, as Tasks matches tags). A
row then shows the text around the first match with the words marked. Opening a note from a search
marks the matches in the editor (`setMarks`) and selects the first; editing or Escape clears them.
Escape in an empty field returns to the note. Sort is **Changed** (newest first, the default),
**Created** or **Title** (A–Z, `localeCompare` with numeric order), kept in the prefs. Rows show
the time for today's notes (`14:05`, `hourCycle: "h23"`) and the date otherwise (`2026-11-02`).

### Keys

Mod-K search, Mod-Alt-N new note, Mod-E switch between Edit and Preview, Mod-S save now (and
keep the browser's Save page dialog away), Mod-B and Mod-I wrap the selection in `**` and `*`
(or remove them), Enter in a list item continues the list (`- `, `1. ` counting on, `- [ ] `) and
Enter on an empty item ends it. Escape in the editor clears search marks. Help lists them.

## Markdown

The dialect is **CommonMark** with the GitHub additions people expect: tables, task lists,
strikethrough (`~~`) and bare `www.`/`https://` autolinks. That is exactly what `@lezer/markdown`
parses with its `GFM` extension, so the editor's colours and the preview read the text alike.
Footnotes, maths, definition lists, emoji shortcodes and wiki links are not supported; they show
as the text typed.

The preview is built from the parse tree with `document.createElement` and `textContent`. It
never assigns `innerHTML` and never copies an attribute from the text except through the rules
below, so no text can produce markup the app did not intend.

- **Raw HTML** (blocks and inline tags) is shown as its source, in the muted code style, and is
  never parsed. HTML comments are left out.
- **Entities**: numeric ones (`&#233;`, `&#xE9;`) and a short list of named ones (`amp`, `lt`,
  `gt`, `quot`, `apos`, `nbsp`, `copy`, `reg`, `trade`, `hellip`, `mdash`, `ndash`, `laquo`,
  `raquo`, `lsquo`, `rsquo`, `ldquo`, `rdquo`, `deg`, `times`, `middot`, `bull`, `euro`, `pound`)
  are decoded. Others stay as typed: the full HTML table would weigh more than the renderer.
- **Links** become `<a>` only for `http:`, `https:` and `mailto:`, opened with
  `target="_blank" rel="noopener noreferrer"`, and for `#fragment`, which scrolls the preview to
  the heading with that ID. Any other destination (`javascript:`, `data:`, `file:`, relative
  paths) is shown as the link's text with its destination in a tooltip, not as a link. Reference
  links resolve from their definitions, matched case-insensitively, as CommonMark says.
- **Images** load only from `https:` (and `http:`), with `referrerpolicy="no-referrer"` and
  `loading="lazy"`, and only once **Show images from the web** is on in Settings; it starts off,
  since loading one tells its server the note was opened. Off, an image is a box with its alt text
  and the host, linking to the address. `data:image/png`, `jpeg`, `gif`, `webp` and `avif` are
  shown always: they are already in the note.
- **Headings** get IDs from their text (lowercase, spaces to `-`, other punctuation dropped,
  `-2`, `-3` for repeats), for fragment links.
- **Task lists** render as checkboxes labelled by their item. Ticking one changes `[ ]` to `[x]`
  (or back) at that place in the text, as one undo step, and saves.
- **Code** blocks are shown as written, without syntax colours. A fence's info string is kept as a
  `data-lang` attribute only.
- **Front matter**: a `---` line at the very top, up to the next `---` or `...` line, is shown as
  a muted block, not as a rule and heading. It stays part of the text.
- Tables keep their column alignment; lists are loose or tight as CommonMark decides, from blank
  lines between items.

The preview re-renders when typing pauses for 300ms. A note over 1,000,000 characters waits for a
1s pause and the status line says "Large note". The editor is CodeMirror, so a large note edits
smoothly.

## Storage

Notes are kept in IndexedDB, database `tools-notes`, store `notes`, one record per note, keyed by
`note.id`:

```ts
interface StoredRecord {
  v: number; // STORED_VERSION, 1
  note: { id: string; title: string; text: string; created: number; updated: number; rev: number };
}
```

Times are milliseconds since 1970. Text is kept with `\n` line ends. The whole collection is read
at start, since search needs every text; a collection of a few thousand notes is a few MB. The
app calls `navigator.storage.persist()`. Settings shows how much is stored
(`navigator.storage.estimate()`) and whether the browser keeps it under pressure.

Each save is one read-write transaction: it reads the record and writes only if its `rev` is the
one this tab last loaded, writing `rev + 1`. Then it tells the other tabs on `BroadcastChannel`
`tools-notes`, as Tasks does; a tab also reloads when shown again or restored from the
back-forward cache.

- A tab with no unsaved edits to the note that changed shows the new text at once
  (`setText(…, "sync")`, so the caret and scroll stay put) and reorders its list.
- A tab whose save finds a newer `rev` saves nothing and shows a bar: "Changed in another tab",
  with **Keep mine** (save over it), **Use theirs** (load it, dropping this tab's edits) and
  **Save mine as a copy** (a new note titled "… (copy)", the other one loaded here).
- A note deleted in another tab while open here shows "Deleted in another tab", with **Keep it**
  (stored again) and **Close**.

`tools.notes.prefs` in localStorage keeps, read field by field with a default for anything missing
or unknown: `sort` (`"changed"`, `"created"`, `"title"`; default `"changed"`), `view` (`"edit"`,
`"split"`, `"preview"`; default `"split"`, the view a new tab opens with), `list` (shown or not,
default `true`), `images` (default `false`), `lastNote` (the note a new tab opens) and `lastExport`
(`YYYY-MM-DD`). The tab's draft (`readDraft("notes", 1)`) keeps the open note, the view, the
search and any unsaved title and text.

**Saved format.** Until Notes is released, a record whose `v` is not `STORED_VERSION`, or that
does not read as a note, makes the store fail closed, and so does a manifest of another version.
Once released, it follows Tasks: a change to a note's shape bumps `STORED_VERSION` (and
`FILE_VERSION` for the manifest) and reads the previous one in `decodeRecords` and
`parseManifest`; a newer version is refused.

### When storage fails

- **Cannot read what is stored** (a newer or unreadable record): the screen Tasks shows, naming
  each problem, with **Download what is stored** (the records as JSON, exactly as read,
  `notes-stored-YYYY-MM-DD.json`) and, once downloaded, **Clear and start again**.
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
  and spaces trimmed, cut to 100 characters, Windows' reserved names (`CON`, `NUL`, `COM1`…)
  given a trailing `_`, and repeats, compared ignoring case, numbered "Shopping (2).md".
- **Import** (the Notes menu, or files dropped on the list) takes `.md`, `.markdown` and `.txt`
  files, several at once, and `.zip` files. A zip with a `notes.json` of this format restores
  titles and dates; any other zip imports every Markdown or text entry at any depth, folders
  ignored. A loose file or an entry without the manifest takes its title from its name without the
  extension, and its dates from the file. Text is decoded as strict UTF-8 (a BOM is dropped, CRLF
  and CR become `\n`).
- Import checks everything before adding anything, and adds all of it in one transaction or
  nothing, naming each problem (`showProblems`): a file that is not UTF-8, one over 10 MB, a zip
  using another compression or zip64, more than 100 MB unpacked (it stops reading there), a
  manifest of another version or one naming a missing file. Other entries are skipped and counted
  ("Skipped 3 files that are not Markdown"). Imported notes get new IDs, so importing twice gives
  two copies, and the list then shows them, newest import first under Changed.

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
view and the phone layout.

## Build

```
apps/notes/src/
  main.ts          boot, store failure and no-storage screens
  app.ts           state, header, wiring; phone history entries
  types.ts         Note
  format.ts        readNote: validates one note (pure)
  store.ts         records, decodeRecords, saveNote with the rev check (applySave, pure), delete,
                   restore, import, onStoreChange
  prefs.ts         tools.notes.prefs, field by field
  list.ts          list rows, empty state, undo bar
  search.ts        normalise, match, snippet, sort (pure)
  note-pane.ts     title field, editor, status line, conflict bars
  words.ts         word and character counts (Intl.Segmenter, else whitespace)
  render.ts        Markdown tree → a plain node model with checked attributes (pure)
  links.ts         safeHref, imageSource, heading IDs, entities (pure)
  preview.ts       node model → DOM, task ticks, scroll following
  transfer.ts      .md and zip export, manifest, parseImport, filenames (pure)
  zip.ts           zip writing and reading, CRC-32
  styles.css
```

**`@tools/editor`** gains `language: "markdown"`, built in the package on `@lezer/markdown` with
`GFM` (pinned exactly, as ADR 003 allows), coloured by `"syntax"`; Markdown list continuation and
emphasis keys; `parseMarkdown(text)`, returning a plain tree (`{ type, from, to, children }` with
Lezer's node names) so the app never imports `@lezer/*`; and the offset at the top of the view
with an `onScroll` option, for the preview to follow. It does not use `@codemirror/lang-markdown`,
which brings HTML, CSS and JavaScript highlighting with it.

**`@tools/ui`** takes what Notes would otherwise copy from Tasks, and Tasks uses it from there:
the IndexedDB plumbing in `store.ts` (open with an upgrade, `writing`, `request`, the change
channel, `persist()`) as `idb.ts`; `dialogs.ts` (`askText`, `confirmAction`, `showProblems`); the
one-line textarea (`one-line.ts`); and the store failure screen. The zip code stays in Notes until
a second app needs it.

Budget: CodeMirror as the JSON app has it is about 120 KB gzipped, `@lezer/markdown` about 20 KB
and the app about 25 KB, so `jsBudget: { entryGzip: 170, totalGzip: 170 }`, set from the measured
build. The editor loads with the page: opening a note is the common first act.

**Tests** (`bun test`, happy-dom where needed): the CommonMark and GFM spec examples for what is
supported, as a test fixture, with the deviations (entities, raw HTML) listed; sanitising
(`javascript:` and `data:` links, `<script>` and event attributes shown as text, quotes in
titles, image sources with the switch on and off); `decodeRecords` and fail-closed; `applySave`
over matching, stale and missing revisions; prefs from missing, wrong and unknown fields;
filenames (reserved names, repeats, 100-character cut, emoji); zip write then read giving the same
files, stored and deflated, and refusing zip64, other methods and oversized content; import of
CRLF, BOM and non-UTF-8 text; search across accents; word counts. Playwright: the phone layout at
320px, Back from a note, two tabs editing one note, and axe.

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
