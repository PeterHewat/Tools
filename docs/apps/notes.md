# Notes

Write Markdown and keep a small collection of notes in this browser, with a live preview, search
and .md export.

A note is a title and its Markdown text; the app edits it, shows it rendered, finds it again, and
moves it in and out as plain `.md` files. It is local notes, not a knowledge base: no folders,
links between notes, sync or attachments.

Catalog entry: slug `notes`, name "Notes", the blurb above, tags `notes`, `markdown`, `writing`,
`preview`, `offline`, `art: true` (`apps/notes/public/art.svg`), `status: "stable"` and
`listed: true`. `compactHeader: 599` is measured on the built app ([Widths](#widths)) and
`jsBudget` is set from the measured build ([Build](#build)).

## Screen

The header holds, after the catalog's "‹ Tools Notes": **List** (icon `sidebar`; shows or hides
the note list), **New note** (`plus`, its tooltip naming Ctrl+Alt+N or ⌘⌥N), and the view as one
`.ui-seg` control, **Edit | Split | Preview** (`edit`, `columns`, `eye`). At the end sit the
Settings cog (a `.ui-menu`), the theme switch and Help (a `.ui-dock`, as in every app).

- **Settings** holds what applies to the whole app: **Sort** (Changed, Created, Title, as
  `menuitemradio`s), **Show images from the web** (a `.ui-switch`), and the storage line
  ([Storage](#storage)).
- **List** on the left, 280px wide: a search field (a one-line textarea, placeholder "Search"), a
  "⋯" **Notes** menu (Import…, Export all), then one row per note: its title, when it was
  changed, and a line of its text. The open note is marked (`aria-current`). Its footer says when
  the notes were last exported ("Last export 2026-11-02", or "Never exported").
- **Note** fills the rest: a title field (a one-line textarea, as in Tasks, so phone keyboards
  show no autofill bar; Enter goes on to the text) with a "⋯" note menu at its end, then the
  editor, the preview or both side by side, and a status line: words and characters ("12 words ·
  80 characters"), brief messages such as "Copied", and the save state. With no note open the pane
  says "No note is open."

Edit shows the editor alone, Preview the rendered note alone, Split both, the preview following
the editor's scroll (the last block starting at or before the editor's top line is put at the top).
A new note opens in Edit whatever the view, since there is nothing to preview, without changing
the view remembered for the next tab.

### Widths

The header was measured on the built app in Chromium and WebKit, as the shared header test
measures. With "‹ Tools Notes" in full it needs 454px beside the list and 421px with the drawer, so it never
forces the 760 and 600 breakpoints: those are the room the note needs, beside a 280px list and
under the drawer. The phone bar needs 296px on a note and 216px on the list. `lib/layout.ts` names
the widths (`PHONE` 600, `DRAWER` 760, `SPLIT` 760), and a test keeps styles.css in step with it.

- From 760px the list sits beside the note, unless List hid it (remembered in the prefs).
- Between 600 and 760px the list is a drawer over the note, opened by List with focus on the open
  note's row. While it is open the note and the bar under it are inert. Choosing a note, Escape, a
  tap on the shade, or reaching the header's other controls (by tap or by Tab) closes it; Escape,
  the shade and choosing a note return focus to List.
- Split is offered while the note area is at least 760px wide, tested with a container query on
  the note area, not the window. Below that the control is **Edit | Preview**, and a chosen Split
  shows as Edit until there is room again.
- "‹ Tools Notes" reduces to "‹" at the catalog's `compactHeader`, 599: the words fit every wider
  layout, so they go exactly where the phone layout starts, and there is no `compactHome`.
- The phone layout, below 600px, shows one screen at a time. The list is the first screen; opening
  a note pushes a history entry (`{ notesNote: id }`), so the browser's Back returns to the list,
  as does List, with focus on the note's row. The view control becomes one **Preview** toggle
  button (`aria-pressed`), and the Settings items move into a "⋯" menu. The bar reads ‹, List, New
  note, Preview, ⋯, theme, Help, and fits 320px on one row. On the list screen, List and Preview
  are hidden. An existing note opens in the last view chosen on the phone (Edit or Preview, kept
  in the prefs); a new note opens in Edit. A reload on a note's history entry comes back to that
  note.

## Notes

- A note has an ID, a title, its text, when it was created and changed, a revision number, and
  whether it is pinned.
  The title is separate from the text, so renaming never edits the Markdown. Two notes may share a
  title. Titles are capped at 200 characters: the field stops there, and an imported title is cut.
  A note with no title is listed by its first line of text, muted, with Markdown markers taken
  off: `#` and `>` only when a space follows, list and task markers, code ticks, and emphasis
  marks only at word edges (so `#tag` and `snake_case` stay), and "Untitled" when nothing is left.
- **New note** (or Mod-Alt-N) opens an empty note with the title field focused. It is stored on
  its first keystroke; a new note left with no title and no text is dropped, so a stray tap leaves
  nothing behind. Pressed while the notes are still being read, it opens one once they are. The first visit shows "No notes yet." with **New note** and **Import**.
- **Rename**: type in the title field. It is saved like the text, and the row follows as it is
  typed.
- **Delete** is in the note menu and asks nothing. The note below it in the list opens (or the one
  above, when it was the last), and a bar at the bottom says "Deleted “Shopping”" with **Undo**,
  which puts back exactly the record the delete removed, ID and dates included, and opens it. If
  another tab stored the note again meanwhile, Undo opens that one rather than writing over it.
  The bar stays until another delete or an import replaces it: there is no timer to beat.
- **Pin to top** in the note menu (**Unpin** on a pinned note) keeps the note above the others
  whatever the sort, each group in that sort, with a pin by its time in the row ("Pinned" to a
  screen reader). The pin is saved at once, after any edits waiting, as a save of its own that
  leaves the changed time as it was. It travels with the note: Export all, Import and other tabs
  keep it. A copy (Save mine as a copy) and a note never stored are not pinned; without storage
  the item is hidden.
- The note menu also holds **Download .md**, **Copy Markdown** and **Copy formatted**: the preview
  as `text/html` with the Markdown as `text/plain`, through `ClipboardItem`. The copy leaves out the
  app's own attributes (classes, IDs, `data-` and `aria-label`), task boxes become ☐ and ☑, and an
  image from the web keeps its remote `src` only while Show images is on; otherwise it is the
  placeholder's text. Copy formatted is hidden where the browser has no `ClipboardItem`. A copy
  says "Copied" or "Not copied — the browser did not allow it" in the status line.

### Saving

The text is saved when typing pauses for 500ms (`debounce`), and at once when another note opens,
the window loses focus, the page is hidden (`visibilitychange`, `pagehide`), before Export all, or
when Mod-S is pressed. Saves run one at a time. The status line says **Saving…** and **Saved**;
when the store refuses, an alert says "Not saved — Storage is full" (or "Storage is not
available") with **Retry** and **Download .md**, and every later change retries after its pause.
A note that cannot be left (its save failed, or a bar waits for a choice) stays open; a bar
waiting for a choice takes focus. Until a save succeeds, the unsaved title and text are also kept
in the tab's draft (`writeDraft`), so a reload or crash restores them and saves again against the
revision they had. A reloaded draft equal to what is stored opens clean, so a save that landed
before a crash is not taken for a conflict with itself. A new note emptied just before a reload
reopens as an empty new note, not as one deleted in another tab. A draft over the 2 MB limit keeps
all but the unsaved title and text, and the status line adds "Not kept in this tab". Closing the
tab drops the draft, so it asks first while the store refuses the edits or a bar waits for a choice.

### Search

The search field (Mod-K) narrows the list as typing pauses for 150ms. Every word typed must appear
in the title or text, ignoring case and accents. Notes folds text its own way: NFD, combining marks
removed, lower-cased, with a map from each folded offset back to the original character, so a
snippet and the marks land on the real characters; a match that ends inside a character NFD
expands (a Hangul syllable) covers the whole character. A row then shows the text around the first
match with the words marked (`<mark>`). Opening a note from a search marks the matches in the
editor (`setMarks`) and selects the first; editing or Escape in the editor clears them. Escape in
the search field clears it, and in an empty field returns to the note (or closes the drawer). With
no match the list says "No note matches the search."

Sort, chosen in Settings and kept in the prefs, is **Changed** (newest first, the default),
**Created** (newest first) or **Title** (A–Z by the listed title, `localeCompare` with numeric
order). Rows show the 24-hour time for today's notes (`14:05`) and the date otherwise
(`2026-11-02`).

### Find and replace

Mod-F (or Find and replace in the note's menu) opens the shared find bar (`@tools/editor/find`)
over the note, switching a Preview to Edit first. It finds as typed, with Match case, and the
count says "3 of 12". Replace replaces the chosen match and moves to the next; with the caret moved off it, the first
press only chooses one; All replaces every match as one undo step and says how many. Enter
in the replace field is Replace, Mod-Enter is All. Escape or the close button closes it; while it
is open, Escape closes it rather than clearing search marks. Another note, or another tab's
change to this one, moves the matches with the text.

### Keys

Mod-K search (it opens the list, the drawer or the phone's list screen first), Mod-Alt-N new note,
Mod-E switch between Edit and Preview, Mod-S save now (and keep the browser's Save page dialog
away), Mod-B and Mod-I wrap the selection in `**` and `*` (or remove them), Enter in a list item
continues the list (`- `, `1. ` counting on, `- [ ] `) or a quote, and Enter on an empty item ends
the list, Backspace after a list or quote marker removes the marker. Mod-F find and replace, F3 / Shift-F3 next and previous match. Escape closes find, or in the
editor clears search marks. In the list, the arrow keys, Home and End move between rows. Help lists them.

Mod-Alt-N off a Mac acts only when `event.key` is `n` or `N`: on Windows AltGr arrives as
Ctrl+Alt, so checking the key code would catch someone typing `ń`. On a Mac, Option composes
another character, so Cmd+Option with `event.code` `KeyN` counts too.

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
- The parse tree does not say whether a list is tight or loose; `lib/render.ts` decides it from
  blank lines between and inside items, by CommonMark's rule.

The preview is built from the parse tree as a plain node model (`lib/render.ts`), then with
`document.createElement`, `setAttribute` and text nodes (`preview.ts`). It never assigns
`innerHTML` or uses any HTML-parsing API (a test scans the app for them), and never copies an
attribute from the text except through the rules below, so no text can produce markup the app did
not intend.

- **Raw HTML** (blocks and inline tags) is shown as its source, in the muted code style, and is
  never parsed. HTML comments are left out.
- **Entities**: numeric ones (`&#233;`, `&#xE9;`) and a short list of named ones (`amp`, `lt`,
  `gt`, `quot`, `apos`, `nbsp`, `copy`, `reg`, `trade`, `hellip`, `mdash`, `ndash`, `laquo`,
  `raquo`, `lsquo`, `rsquo`, `ldquo`, `rdquo`, `deg`, `times`, `middot`, `bull`, `euro`, `pound`)
  are decoded. Others stay as typed: the full HTML table would weigh more than the renderer.
  Backslash escapes and entities are decoded in one left-to-right pass (`decodeInline`), never one
  after the other.
- **Links** go through one function, `safeHref`, for inline, reference and autolinks alike
  (`<scheme:…>` included). It decodes the destination first, then parses it with `new URL`; a
  relative one is not a link. It allows the protocols `http:`, `https:` and `mailto:`, or a
  destination starting with `#`, and sets `href` to exactly the string it checked. An `http(s)`
  destination must have `//` after the colon and no backslash, since a browser resolves `https:x`
  against the page and reads `\` as `/`. Allowed links open with `target="_blank" rel="noopener
noreferrer"`; a `#fragment` link scrolls the preview to `user-content-<fragment>` itself.
  Anything else (`javascript:`, `data:`, `file:`, relative paths) is shown as the link's text with
  its destination in a tooltip, not as a link. A link's destination is read only after its text,
  so an address inside the text stays text, and no link is made inside another. Reference links
  resolve from their definitions, matched case-insensitively, the first definition winning.
- **Images** load only from `https:` (and `http:`), with `referrerpolicy="no-referrer"` and
  `loading="lazy"`, and only once **Show images from the web** is on in Settings; it starts off,
  since loading one tells its server the note was opened. The page's security policy allows images
  from any site for this (`webImages` in the catalog); the setting is what holds them back. Off, an image is a box reading its alt
  text and the host ("Diagram · images.example.com"), linking to the address. `data:image/png`,
  `jpeg`, `gif`, `webp` and `avif` are shown always: they are already in the note.
- **Headings** get IDs from their text, slugged as GitHub does (lowercase; letters, numbers, `-`
  and `_` kept; spaces to `-`; repeats get `-1`, `-2`), prefixed `user-content-`, so a heading
  can never take the ID of one of the app's own elements.
- **Task lists** render as checkboxes labelled (`aria-label`) by their item's first line, or
  "Task". A box ticked while the preview is behind the text (within its pause after typing or
  another tab's change, or a note too long to render as it is typed) only brings the preview up to
  the text: nothing is written, and the person ticks the box again on what the preview now shows.
  Otherwise the text at the item's offset is checked to be `[ ]`, `[x]` or `[X]`; if it is, it
  changes to `[x]` (or back to `[ ]`) as one undo step and saves; if not, nothing is written. The
  preview stays where it was scrolled, and the box keeps focus.
- **Direction:** each block of the preview, each line of the editor, and titles read in the
  direction of their own text (`dir="auto"`, `lineDirection`), so Arabic and Hebrew run from the
  right. Code blocks do not.
- **Code** blocks are shown as written, without syntax colours. The first word of a fence's info
  string is kept as a `data-lang` attribute only.
- **Front matter**: a first line that is exactly `---` (trailing spaces or tabs allowed), up to
  the next such line, is shown as a muted block, not as a rule and heading. Only `---` closes it;
  without a closing line the text is ordinary Markdown. It is a block extension to
  `@lezer/markdown`, so the editor colours it the way the preview shows it. It stays part of the
  text.
- Tables keep their column alignment, and short rows are padded.

The preview re-renders when typing pauses for 300ms. A note over 1,000,000 characters waits for a
1s pause and the status line says "Large note". Over 5,000,000 characters the preview waits for a
**Refresh** button, and opening such a note shows "A note this long is previewed when you press
Refresh." So does a note whose last render took over 500ms, whatever its length: some text is
slow for its size (a list nested 2,000 deep is 4 MB that takes about 2 s to parse). Refresh
renders and measures again, and opening a note starts its measure afresh. The editor is
CodeMirror, so a large note edits smoothly.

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
  pinned: boolean;
}

interface StoredRecord {
  v: number; // STORED_VERSION, 2 (version 1 had no pinned: read as false)
  note: NoteRecord;
}
```

Times are milliseconds since 1970. Text is kept with `\n` line ends. The whole collection is read
at start, since search needs every text; a collection of a few thousand notes is a few MB. The
app calls `navigator.storage.persist()`. The storage line in Settings says "This site stores 4.2
MB" (`navigator.storage.estimate()`, which counts the whole site, not this app), "Notes take
1.1 MB" (the UTF-8 size of the notes' text), and "Kept under storage pressure" or "May be cleared
under storage pressure", leaving out what the browser does not say.

Each save is one read-write transaction: it reads the record and writes only if its `rev` is the
one this tab last loaded, writing `rev + 1` (`applySave`). Then it tells the other tabs on
`BroadcastChannel` `tools-notes`. The message carries no data, as in Tasks: on it a tab reloads
every note and compares each `rev` with the one it holds. A tab also reloads when shown again or
restored from the back-forward cache. A reload that cannot read the store changes nothing, and is
never taken for a deletion.

- A tab with no unsaved edits to the note that changed shows the new text at once
  (`setText(…, "sync")`, so the caret and scroll stay put) and reorders its list.
- A tab whose save finds a newer `rev` saves nothing, the status line says "Not saved", and a bar
  says "Changed in another tab", with **Keep mine** (save over it), **Use theirs** (load it,
  dropping this tab's edits) and **Save mine as a copy** (a new note titled "… (copy)", the other
  one loaded here). If the other version cannot be read, the bar says so and forces nothing.
- A note deleted in another tab while open here shows "Deleted in another tab", with **Keep it**
  (stored again, but only while nothing is stored under its ID; a note back at another `rev` shows
  the conflict bar instead) and **Close** (no note left open). With nothing typed here, opening
  another note simply leaves it.

The bar shows one message at a time, each staying until acted on or replaced, the most pressing
first: changed in another tab, deleted in another tab, then the last Undo or import summary (one
slot, so an import replaces Undo), then the no-storage message. Delete while "Changed in another
tab" waits focuses the bar instead, since that choice comes first; on "Deleted in another tab" it
is Close. A button pressed from the keyboard does not strand focus when its message goes: once its
action is done, focus moves to the next message's first button, or else to the note when it is on
the screen (the editor, or the preview in Preview), else to the list (its open or first row, or
List when the list is hidden).

`tools.notes.prefs` in localStorage keeps, read field by field with a default for anything missing
or unknown: `sort` (`"changed"`, `"created"`, `"title"`; default `"changed"`), `view` (`"edit"`,
`"split"`, `"preview"`; default `"split"`, the view a new tab opens with), `phoneView` (`"edit"`,
`"preview"`; default `"edit"`, the view an existing note opens in on the phone), `list` (shown or
not, default `true`), `images` (default `false`), `lastNote` (the note a new tab opens) and
`lastExport` (`YYYY-MM-DD`, a real date). The tab's draft (`readDraft("notes", 1)`, read field by
field) keeps the open note's ID, its base `rev`, whether it was made with New note in this tab
(`fresh`; a draft without it takes a note at `rev` 0 as new) and when (`created`), the view, the
search, and any unsaved title and text. A setting is changed in what is stored, not written over
it with this tab's copy, so two tabs never undo each other's. A tab opens the note its draft names, with its edits, else `lastNote`, else the first in the
sort.

**Saved format.** The store fails closed on a record whose `v` is newer than `STORED_VERSION`, or
that does not read as a note. Version 2 added `pinned`; a version 1 record reads as not pinned,
and is written as version 2 at its next save. The manifest is only read by Import, so a manifest of an unknown version
is a named import problem, not a store failure. Notes is released, so it follows Tasks (AGENTS.md's
saved formats): a change to a note's shape bumps `STORED_VERSION` (`lib/records.ts`, read in `decodeRecords`) and
`FILE_VERSION` for the manifest (`lib/transfer.ts`, read in `parseImport`), each reading the
previous one; a newer version is refused.

### When storage fails

- **Cannot read what is stored** (a newer or unreadable record): `showStoreFailure` from
  `@tools/ui`, as Tasks shows it, titled "Your notes cannot be read", naming each problem ("Stored
  record 3 has format version 3; this version of the app reads version 2 and earlier."), with **Download what is
  stored** (the records as JSON, exactly as read, `notes-stored-YYYY-MM-DD.json`) and **Clear
  storage**, behind a confirm: "Delete every note stored in this browser? Download them first if
  you may want them." The header's controls are disabled.
- **No IndexedDB at all** (blocked site data, some private windows), or a store that will not
  open: the app opens one note kept in the tab's draft, with a bar that stays and names the
  browser's reason, as Tasks does: "This browser is not keeping notes. This browser has no
  IndexedDB storage. Download to keep this one.", with **Download .md**. New note, Import and
  Export all are off, and Delete is hidden.
- **A save refused** (quota, the store closed): the status line above. The text never leaves the
  screen because of it.

Private windows that do give IndexedDB lose it on closing, and the page cannot tell. Help says so.

## Import and export

- **Download .md** writes the note's text, `\n` line ends, UTF-8 without a BOM. The title is not
  added to the text.
- **Export all** saves the open note, then writes `notes-YYYY-MM-DD.zip` (local date): one `.md`
  per note, in the list's sort, named from its title, and `notes.json` beside them:

  ```json
  {
    "format": "tools-notes",
    "version": 2,
    "exported": "2026-12-08T09:30:00.000Z",
    "notes": [
      {
        "file": "Shopping.md",
        "title": "Shopping",
        "created": "2026-11-02T08:00:00.000Z",
        "updated": "2026-12-01T17:12:40.000Z",
        "pinned": false
      }
    ]
  }
  ```

  The `.md` files are exactly each note's text, so the backup opens anywhere without Notes. An
  entry is deflated with `CompressionStream("deflate-raw")` when that makes it smaller, and stored
  otherwise or where the browser has none, with UTF-8 names (flag bit 11) and the note's changed
  time as its DOS time. It sets `lastExport`. When the store refuses the open note's save (storage
  full), the export holds that note as typed, so a backup made to rescue it has the latest text.
  Export all is off while there is nothing to export, but a first note the store never took, with
  a title or text, counts: it is exported alone.

- **File names** come from the title (or its first line, or "Untitled"): whitespace to one space,
  characters `/ \ : * ? " < > |`, control characters and lone surrogates removed, leading and
  trailing dots and spaces trimmed, cut to 100 code points and 240 UTF-8 bytes without splitting a
  code point, then trimmed of dots and spaces again. Windows' reserved names (`CON`, `NUL`,
  `COM1`…, whatever follows a dot) are given a trailing `_`, and repeats, compared ignoring case,
  are numbered "Shopping (2).md".
- **Import** (the Notes menu, or files dropped anywhere on the page, which shows what a drop
  will do while they are held over it) takes `.md`, `.markdown` and `.txt`
  files, several at once, and `.zip` files. A zip with a `notes.json` of this format at its root
  restores titles, dates and pins (a version 1 manifest has no pins); a Markdown entry the manifest does not list is imported as a loose
  file and counted in the summary. A `notes.json` of another format is an ordinary file, and such a
  zip imports every Markdown or text entry at any depth, folders ignored. Import does not read
  `__MACOSX/` entries or dot-files. A loose file or an entry without the manifest takes its title
  from its name without the extension, and both its dates from its last-modified time: the
  file's, or the zip entry's (DOS local time, to 2 seconds). Titles become one line (tabs and line
  breaks to a space, lone surrogates dropped) before the 200-character cut. Text is decoded as
  strict UTF-8 (a BOM is dropped, CRLF and CR become `\n`).
- The zip reader takes names, sizes and methods from the central directory, since entries written
  with a data descriptor (flag bit 3) leave them out of the local header. Names without the UTF-8
  flag are read as UTF-8 when they are, else as code page 437. It inflates with
  `DecompressionStream("deflate-raw")`, fed 16 KB at a time so a size that lies cannot fill memory;
  where the browser has none, a deflated entry is a named problem. Entries Import does not read are
  never unpacked or checked, only counted as skipped.
- Import checks everything before adding anything, and adds all of it in one transaction or
  nothing, naming each problem (`showProblems`, "Nothing imported"): a file that is not UTF-8, one
  over 10 MB, a damaged zip, zip64, and, among the entries it reads, encryption, another
  compression, a deflated entry the browser cannot inflate, a wrong size or CRC, or more than 100
  MB unpacked in one zip (it stops reading there); those two sizes are 1 GB for the notes of a zip
  Export all wrote, told by its manifest, since the export has no limit; a manifest of an unknown version, a malformed
  one, or one naming a file that is missing or that Import does not read. Other files are skipped
  and counted. Imported notes get new IDs, so importing twice gives two copies, and they keep their
  dates. A bar then says what happened ("Added 12 notes. 1 was not in the manifest. Skipped 3
  files that are not Markdown.", or "Added no notes.") and the first note added opens.

## Help

What is stored where and that it is not a backup; private windows; when a note is saved; Export
all and what is in the zip, Import and Download .md; the Markdown supported and what the preview
leaves out (raw HTML, scripts, unknown links); ticking tasks; why images from the web are off; what
happens when two tabs edit one note; the keys, including Escape then Tab to leave the editor.

## Privacy, offline and accessibility

Nothing leaves the device except images from the web once switched on, and links the person
follows. The app works offline like every tool (the site's service worker).

The list is a `<ul>` of buttons, reached by Tab and moved through with the arrow keys. The editor
is labelled with the note's title ("Note" while it has none), the preview is a focusable region
named "Preview", and headings in it are real headings. Save state is a polite live region; a
failed save is an alert. The seg buttons and the phone Preview toggle use `aria-pressed`, the
image setting is a `.ui-switch`. The drawer does not slide when reduced motion is asked for. An
axe check runs in both themes on the list, an open note in each view, Settings, Help, the hidden
list, the drawer and the phone layout with its "⋯" menu.

## Build

```
apps/notes/src/
  main.ts          boot: reads every note; the failure screen (showStoreFailure) or no storage
  app.ts           state, header, Settings, keys; the layouts by width: drawer, phone screens and
                   their history entries
  session.ts       the open note: saving with the rev check, opening and leaving, other tabs'
                   changes and their bars, Delete and Undo, what a tab opens at start
  list.ts          search field, Notes menu, rows kept by ID, empty state, footer; the bar
  note-pane.ts     title field, note menu, editor, status line
  preview.ts       node model → DOM, task ticks with the offset check (tickEdit), scroll
                   following, the HTML for Copy formatted
  files.ts         Import, Export all, Download .md, the two copies
  store.ts         openStore and the IndexedDB writes: load, save, delete, restore, add, clear
  styles.css
  lib/             pure logic, tested under bun test
    types.ts       NoteRecord, View, PhoneView
    format.ts      readNote: validates one note; newId
    records.ts     StoredRecord, STORED_VERSION, decodeRecords (fails closed), applySave
    draft.ts       the tab's draft, field by field, and its over-the-limit fallback
    prefs.ts       tools.notes.prefs, field by field
    restore.ts     which note a reloaded tab opens, and whether its edits are unsaved
    sync.ts        what a reload means for the open note, copy titles, the bars' order
    layout.ts      PHONE, DRAWER, SPLIT; the view shown; the phone's history entries
    keys.ts        Mod-Alt-N
    search.ts      fold with an offset map, match, snippet, sort, list titles and times
    page.ts        the status line's counts, save failure reasons, the storage line, row lines
    words.ts       word and character counts (Intl.Segmenter, else whitespace)
    links.ts       safeHref, imageSource, heading IDs, entities and escapes
    render.ts      Markdown tree → a plain node model; tight and loose lists
    transfer.ts    .md and zip export, manifest, parseImport, file names, the import summary
    zip.ts         zip writing and reading (central directory, DOS times), CRC-32, the
                   compression streams
```

The editor loads with the page: opening a note is the common first act. The built app is 163.2
KiB of gzipped JavaScript, all in the entry: CodeMirror as `@tools/editor` has it, `@lezer/markdown`
with `GFM`, and the app. The catalog sets `jsBudget: { entryGzip: 169, totalGzip: 169 }` (KiB).

### Packages

**`@tools/editor/markdown`** is a subpath that `index.ts` does not import, so JSON, JWT, Codec and
Digests, close to their budgets, do not grow ([editor description](../editor.md#markdown)). It
exports `markdownLanguage`, a `CustomLanguage` for `createEditor`'s `language` (`@lezer/markdown`
with `GFM` and front matter, the Markdown colours from the site's tokens, and the keys Mod-B,
Mod-I, Enter and Backspace, the last two `@codemirror/lang-markdown`'s), and `parseMarkdown(text)`,
a plain `{ type, from, to, children }` tree with Lezer's node names, so the app never imports
`@lezer/*`. `@lezer/markdown` 1.8.3 and `@codemirror/lang-markdown` 6.5.3 are pinned exactly, as
ADR 003 allows. `createEditor` has the prose options Notes uses: `gutter: false`,
`lineWrapping: true`, ``closeBrackets: "`(["`` (backtick, `(` and `[`, no quotes), and
`onScroll` with `Editor.topOffset` for the preview to follow. A labelled editor's text carries
`tabindex="0"`, so axe does not take a long note's scroller for a region the keyboard cannot reach.

**`@tools/ui`** holds what Notes and Tasks share; Tasks uses all of it with its own wording, and
its database, versions and channel did not change.

- `idb.ts`: `openStore({ name, version, store, upgrade, channel, openError })`, returning
  `{ writing, request, announce, onChange, persist }`. `decodeRecords`, `STORED_VERSION` and the
  failure type stay in each app.
- `dialogs.ts`: `askText`, `confirmAction`, `showProblems`, with the shared `ui-dialog…` classes
  and the danger button `ui-btn--danger` (`dialogs.css`, imported by `base.css`). The dialog
  field rule targets the `textarea`.
- `one-line.ts`: `bindOneLine`, `oneLineField` and `composing`.
- `store-failure.ts`: `showStoreFailure(container, { title, intro, problems, records, dumpName,
clearMessage, clear, onStop })` and `storedDump(records, prefix, now)` (local date).
- `icons.ts` has `sidebar` (List), `columns` (Split) and `eye` (Preview).

The zip code stays in Notes until a second app needs it.

## Tests

Pure logic, under `bun test` (happy-dom for `preview.ts`): the app's own cases for each Markdown
feature supported and each deviation, not a vendored copy of the CommonMark or GFM spec examples
(those are CC BY-SA 4.0; the repo is MIT); tight and loose lists; task boxes, their labels and
offsets; front matter closed only by `---`; heading IDs with the prefix, repeats and `#frag` links;
autolinks with trailing punctuation and email; addresses inside link text and alt text; `safeHref`
over `java&#115;cript:`, `<javascript:x>`, `JAVASCRIPT:`, `https:x`, backslashes, leading spaces and
control characters, and `data:` links; one-pass decoding; `<script>` and event attributes shown as
text, quotes in titles, image sources with the switch on and off; the DOM built with exactly the
model's attributes, and a scan for HTML-parsing APIs; task ticks against stale and changed text, and
a tick on a preview behind the text dropped; Copy formatted's HTML; `decodeRecords` and fail-closed;
`applySave` over matching, stale and missing revisions and each `force`; prefs and the draft from
missing, wrong and unknown fields, and the draft over its limit; `restoreOpen` over every draft a
crash can leave; `syncOpen`, copy titles and the bars' order; file names (reserved names, repeats,
the code-point and byte cuts with emoji and surrogate pairs); zip write then read, stored and
deflated, with data descriptors, DOS times and code page 437 names, refusing zip64, other methods,
encryption, CRC mismatches, deflate without `DecompressionStream` and oversized content even when
the sizes lie, and unwanted entries never inflated; import of manifests (unlisted files, unknown
versions, missing files, bad dates, files Import does not read), CRLF, BOM and non-UTF-8 text, and
the summary; search across accents and Hangul with offsets mapped back; list titles and row lines;
word counts; Mod-Alt-N against AltGr and Mac's Option; styles.css against `lib/layout.ts`. In
`@tools/ui`, the moved modules' tests, and `openStore` with Tasks' name and versions; in
`@tools/editor`, the Markdown keys, front matter and the prose options.

Browser (`tests/browser/notes.spec.ts`, Playwright): a new note saved, listed and reopened after a
reload; text typed just before a reload; renaming; Delete and Undo; Export all and importing it
back, and Export all rescuing a first note the store refused; two tabs following each other, the
conflict bar and each choice, a note deleted in another tab kept or closed, focus after each bar
button pressed from the keyboard, and a third tab's Keep it turning the bar into a conflict; the
drawer between 600 and 760px and its focus; Split by the note area's width; the phone layout at
320px, Back from a note, and a refused New note there; search marks; the three views and Mod-E;
Split's scroll following; scripts and unsafe links shown as text; ticking a task; images and Show
images; Mod-Alt-N; the two copies; axe in both themes.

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
- **The subpath supplies a `CustomLanguage`.** `Language` accepts an opaque `{ extension }`, so
  `index.ts` imports nothing new and the Markdown code reaches only the apps that import the
  subpath.
- **A Markdown highlight style in the package.** The `syntax` colours know only JSON and XML
  tokens; the Markdown style uses the site's tokens so both themes work.
- **The Markdown keys live inside `markdownLanguage`, at `Prec.high`.** An app gets them by
  choosing the language, and its own `keys` still win.
- **Prose options on `createEditor`.** Line numbers and a fold gutter are noise beside prose,
  lines must wrap, and auto-closed quotes get in the way of apostrophes, so only backtick, `(` and
  `[` close. The characters are language data at the highest precedence, so the language's own
  set cannot override them.
- **`@codemirror/lang-markdown`, measured, then used.** Tree-shaking drops its HTML, CSS and
  JavaScript languages; its two commands cost 2.6 KiB gzipped, less than a port to maintain. Its
  CommonMark language data is reused so those commands find the language they look for.
- **Enter on an empty item always ends the list** (`nonTightLists: false`). Otherwise Enter on a
  tight list's empty second item makes the list loose instead of ending it.
- **Front matter as a Lezer block extension, at the document start, closed only by `---`.** One
  extension used by the editor and `parseMarkdown` keeps colours and preview in agreement; `...`
  as a closer is a YAML detail people rarely mean, and an unclosed `---` stays ordinary Markdown
  rather than swallowing the note.
- **A labelled editor's text has `tabindex="0"`.** It is already a tab stop, so no stop is added;
  the attribute only tells axe the scrollable text is reachable.
- **The IndexedDB, dialog, one-line and failure-screen code moves to `@tools/ui`.** Notes is the
  second app to need it, so it moves rather than being copied; Tasks keeps its database name,
  versions and channel, so nothing stored changes, and each app keeps its own record decoding.
- **`openStore` names its object store, and `showStoreFailure` takes `clearMessage`.** Each app's
  store and the confirm before clearing it are in that app's words.
- **The danger button is `ui-btn--danger`.** It follows the `ui-btn--primary` and `ui-btn--small`
  modifiers it sits beside.
- **Pure logic in `lib/`, as Diff.** What can be decided over plain data (records, the draft,
  restore, sync, search, links, render, transfer, zip) is tested without a DOM; `src/` keeps the
  DOM and IndexedDB, and `store.ts` is the thin half of `lib/records.ts`.
- **A reloaded draft equal to what is stored opens clean.** A save that landed just before a crash
  would otherwise come back as unsaved edits at an old `rev` and conflict with itself; a new note
  keeps its ID, so it is not stored twice.
- **One source for the breakpoints, `lib/layout.ts`.** The script's media queries and styles.css
  must agree, so a test reads the CSS against it.
- **Notes folds text for search itself, with an offset map.** Snippets and editor marks need
  positions in the original text, which `Intl.Collator`, as Tasks uses for tags, does not give. A
  match ending inside an expanded character covers it whole, so a mark never splits a character.
- **List titles strip markers cautiously.** `#` and `>` only before a space, emphasis only at word
  edges, so `#tag` and `snake_case` are not mangled.
- **Heading IDs prefixed `user-content-`.** A note's heading can then never take the ID of the
  app's own elements, as on GitHub; the preview scrolls to it itself on a `#` link.
- **Deviations from CommonMark and GFM stated in the body; tests are the app's own.** People read
  the Markdown section, not the tests; the spec examples are CC BY-SA 4.0 and the repo is MIT.
- **Link checks decode first and set `href` to what was checked.** Checking a string other than
  the one used is how `java&#115;cript:` gets through; `new URL` and an allow-list leave no parsing
  of our own to get wrong.
- **`http(s)` destinations need `//` and no backslash.** `new URL("https:x")` is absolute, but a
  browser resolves it against the page, and reads `\` as `/`; holding to both keeps the checked
  string meaning the same to the browser.
- **Escapes and entities are decoded in one pass.** Decoding one after the other would decode what
  the first produced (`\&amp;`, `&amp;#106;`).
- **A link's destination is read after its text.** An address typed inside link text is text, not
  a second destination or a link inside a link.
- **Task checkboxes are labelled by their item's first line.** A screen reader then says which
  task it ticks, rather than "checkbox" down the list.
- **Imports keep their dates, and the first added note opens.** A restored backup should sort as
  it was; the summary bar says what arrived and opening the first shows where.
- **A draft over 2 MB keeps all but the unsaved text.** The tab still reopens the right note as
  it was, and the status line says the text is not kept rather than failing quietly.
- **The list beside the note from 760px, a drawer from 600px, Split by a container query.**
  Whether Split fits depends on the note area, not the window, and every figure is measured on
  the build rather than guessed.
- **`compactHeader` 599, no `compactHome`.** Measured, "‹ Tools Notes" fits every layout from
  600px, so the words go exactly where the phone bar, which starts with "‹" alone, takes over.
- **The open drawer makes the note and the bar inert, and the header closes it.** Focus cannot
  wander behind the shade, and reaching Settings, the theme or Help means leaving the list.
- **A tick on a preview behind the text is dropped, not mapped forward.** Its offset belongs to
  the text that was rendered, and another task's marker may sit there now, so checking the marker
  is not enough. Catching up and letting the box be ticked again is simpler than mapping the
  offset through every edit since, and the person sees what they tick.
- **"This site stores X".** `navigator.storage.estimate()` counts the whole origin, so it is named
  as such, beside the notes' own total.
- **Mod-Alt-N checks `event.key`, and on a Mac the key code too.** AltGr is Ctrl+Alt on Windows,
  so a key-code check there would swallow `ń`; on a Mac, Option composes another character, and
  Cmd+Option has no AltGr to confuse it with.
- **Header icons in `@tools/ui`.** `sidebar`, `columns` and `eye` join `icons.ts`, as every icon
  does, rather than being drawn in the app.
- **Sort, Show images and the storage line in Settings.** They apply to the whole app, which is
  what the Settings cog is for; the Notes menu keeps Import and Export all.
- **The store fails closed; the manifest is import-only.** An unreadable record stops the app with
  the failure screen, while an unknown manifest version is just a named import problem; one name,
  `parseImport`, reads it.
- **A store that cannot be read is never a deletion.** A failed reload changes nothing, and Use
  theirs that cannot read theirs forces nothing, so a passing error never drops a note or its
  edits.
- **One bar at a time, most pressing first.** A choice another tab forced comes before an Undo,
  and Delete while that choice waits focuses it, so nothing is deleted from under a conflict.
- **The zip reader trusts the central directory.** Data descriptors are common,
  `DecompressionStream` is not everywhere, DOS times are local to 2 seconds, and unlisted `.md`
  files in a manifest zip are kept rather than dropped.
- **Zip checks apply only to the entries Import reads.** A `.DS_Store`, an image or a
  `__MACOSX/` copy in an otherwise good zip should not refuse it; those are counted, never
  unpacked. The 100 MB limit (1 GB for a zip Export all wrote) is per zip, and inflating in 16 KB slices stops at it even when the
  declared sizes lie.
- **File names cut by code point and by UTF-8 bytes; titles capped at 200.** Cutting mid-pair
  makes an invalid name, 100 code points can still pass a file system's 255 bytes, and the trim
  runs again because the cut can expose dots or spaces. Imported titles are made one line first,
  since the title field holds one.
- **Change messages carry no data.** A tab reloads every note and compares `rev`, so the message
  format Tasks relies on does not change.
- **`NoteRecord`, not `Note`.** `@tools/editor` already exports `Note`.
- **Copy formatted follows Show images.** A copy should not load remote images the preview does
  not; without `ClipboardItem` the item is hidden rather than failing.
- **A Refresh button above 5,000,000 characters, or after a render over 500ms.** Past that,
  re-rendering after every pause would make typing stall. The time is measured rather than
  guessed from the text: parsing is slow on long runs of indentation, not only on length, and a
  measure catches any such text. Parsing in a worker would avoid even the one render that finds
  it out, at the cost of a second bundle and the parser sent to it.
- **A phone opens a note in its last view.** Someone reading on the phone keeps reading; a new
  note has nothing to preview, so it opens in Edit.
- **Catalog: `art: true`, `status: "stable"`, `listed: true`.** It was listed from the start as a
  beta, and left beta once reviewed; its budget comes from the measured build. Stable, its stored
  notes are a saved format: they must keep opening across versions.

## Scope boundaries

One device and one person. Out of scope: sync, sharing, accounts, collaboration, plugins,
rich-text editing, attachments and an image library, links between notes, a device folder
(File System Access), and publishing.

## Later

- Tags on notes, with a filter in the list, as in Tasks.
- Syntax colours in the preview's code blocks, from `@tools/editor`'s languages.
- Print, through the preview and a print stylesheet.
- Links between notes (`[[Title]]`), if the collection grows into needing them.
- Import an export that was unpacked and zipped again, with `notes.json` inside one top-level
  folder rather than at the root.
