# Magnet

Not built yet. Status and build order are on the [roadmap](../README.md).

Read, check and build magnet links, convert torrent infohashes between their forms, and inspect a
`.torrent` file: its files, pieces and trackers, and the infohash computed from it.

The input is a torrent **infohash**, the hash of a torrent's `info` dictionary, not a hash of a
downloaded file; that is what [Digests](digests.md) is for. A hash alone makes a minimal magnet
link but cannot recover a name or trackers. Everything happens in the page: the app never contacts
a tracker, the DHT or a peer, and never fetches metadata.

Catalog entry: slug `magnet`, name **Magnet**, title "Magnet Link and Torrent Inspector", blurb
"Inspect torrent files and convert infohashes and magnet links, v1, v2 and hybrid.", tags
`magnet`, `torrent`, `infohash`, `bittorrent`, `developer`; `art: true`.

## Screen

The header holds, after the catalog's start, a `.ui-seg` of two views, **Link** (which a new tab
opens on) and **Batch**, then in `.ui-header-end` the Settings cog (`bindMenu`), the theme switch
and Help (`bindToolHelp("magnet")`, a `.ui-dock`). The view is kept in the tab's draft.

**Link** has four cards (`.ui-card`, headings in `.ui-row`, counts and errors in `.ui-note`).
From 900px they sit in two columns: Input and Fields on the left, Link and Torrent on the right.
Below that they are one column in the order Input, Link, Fields, Torrent, so the result stays
near what was pasted.

- **Input**: a textarea for a magnet link, a bare infohash or `urn:btih:`/`urn:btmh:` value, with
  "Open torrent" (`pickFiles(".torrent")`) and drop anywhere on the page (`onFileDrop`). A note
  says what was read: "Magnet link · 3 trackers", "v1 infohash (Base32)", "ubuntu.torrent · 6.1 MB".
  Reading the input, as typing pauses (`debounce`, 150 ms) or a file is opened, replaces the fields.
- **Fields**: what the link holds, editable (see [Fields](#fields)). Editing a field rebuilds the
  link and leaves the input as written; the input's note then reads "Fields edited since".
- **Link**: the canonical magnet link in a read-only wrapping textarea with Copy (`copyText`) and
  its length, "Copy minimal" (the `xt` parameters alone), and **QR code**, which writes the
  [Codes](codes.md) draft for this tab as plain text holding the link (`type: "text"`,
  `text-content`, keeping the rest of that draft) and follows a plain link to `../codes/`. Below,
  each infohash form with its own Copy: v1 hex, v1 Base32, v2 hex, v2 multihash (`1220…`) and v2
  truncated (the first 20 bytes, which trackers, the DHT and the peer handshake use for a v2
  torrent). A form that does not apply is left out. While any field has an error, the card says
  "Fix the fields marked above." and shows no link.
- **Torrent**: shown only after a `.torrent` file is read (see [Torrent files](#torrent-files)).

The phone header follows the shared levels, measured at build: "Tools" drops at `compactHome`,
then "‹ Tools Magnet" becomes "‹" at `compactHeader`. Nothing folds into a "⋯" menu: at 320px
"‹", the two views, Settings, theme and Help fit in one row.

Settings holds two switches (`.ui-switch`), both for the whole app: **Base32 for v1** (off: the
link carries `urn:btih:` in lowercase hex; on: uppercase Base32) and **Keep unknown parameters**
(on: parameters the app does not know are kept, unchanged, at the end of the link).

## Reading input

The input is trimmed. Anything not starting `magnet:` (in any case) is read as a bare value; the
whole value has white space removed first.

| Bare value                              | Read as                      |
| --------------------------------------- | ---------------------------- |
| 40 hex digits                           | v1 infohash                  |
| 32 characters of `A–Z`, `2–7`, any case | v1 infohash in Base32        |
| 64 hex digits                           | v2 infohash                  |
| `1220` and 64 hex digits                | v2 infohash as a multihash   |
| `urn:btih:…` or `urn:btmh:…`            | as the `xt` value it matches |

Anything else is "An infohash is 40 hex or 32 Base32 characters (v1), or 64 hex (v2). This has
N.". A 32-character value holding `0`, `1`, `8` or `9` adds "Base32 uses A–Z and 2–7; 32 hex
digits is likely an MD5, not an infohash."

A magnet link ([BEP 9](https://www.bittorrent.org/beps/bep_0009.html)) must continue with `?`
("A magnet link starts magnet:?"). Its query is split on `&`; an empty piece is skipped. Each
piece splits at its first `=`; a piece with no `=` is "Parameter N has no value.". Keys are read in
any case and written in lower case, and a numbered key (`tr.1`, `xt.2`) is read as its base key.
Values are percent-decoded to bytes and read as strict UTF-8 (`textFromBytes`): `%` not followed
by two hex digits is "Bad percent-encoding in tr: %4G", and bytes that are not UTF-8 are "dn is not
valid UTF-8 after decoding.". Characters outside ASCII pasted as they are (an IRI) are accepted.
In `dn` and `kt` a `+` is a space, as clients write them; in every other value it is a plus.

| Key    | Meaning                                                               | Rule                                                                        |
| ------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `xt`   | exact topic                                                           | `urn:btih:` + a v1 hash, `urn:btmh:` + a v2 multihash; see below.           |
| `dn`   | display name                                                          | First one kept; more are noted "2 names; kept the first."                   |
| `xl`   | exact length                                                          | Decimal bytes, no sign or leading zeros, up to 2^53 − 1.                    |
| `tr`   | tracker                                                               | A list in order; exact repeats dropped and counted.                         |
| `ws`   | web seed ([BEP 19](https://www.bittorrent.org/beps/bep_0019.html))    | A list, as `tr`.                                                            |
| `xs`   | exact source, `as` acceptable source                                  | Lists, as `tr`.                                                             |
| `x.pe` | peer address                                                          | `host:port`, `a.b.c.d:port` or `[v6]:port`, port 1–65535.                   |
| `kt`   | keywords                                                              | Split on `+` (after decoding, on spaces).                                   |
| `so`   | select only ([BEP 53](https://www.bittorrent.org/beps/bep_0053.html)) | Zero-based file indices and inclusive ranges, `0,2,4-6`, sorted and merged. |

The `urn:` prefixes are read in any case. Another multihash code than `1220` is "Only SHA-256
multihashes (1220…) are BitTorrent v2.". Other URNs (`urn:sha1:`, `urn:ed2k:`) are kept under
other parameters with a note; with no `btih` or `btmh` at all the link is "No BitTorrent infohash
in xt.". A bad `so`, or a range running backwards, is "so must be indices like 0,2,4-6.".

One `btih` and one `btmh` at most: repeats of the same hash collapse, and two different ones are
"Two different v1 infohashes; a magnet link names one torrent.". Both together are a hybrid
torrent; nothing in the link proves they belong together, and the note says so. Any other key is
kept, raw, under other parameters. When one looks like part of a tracker URL split at an unescaped
`&` (it follows a `tr` holding `?`), the note says "uk: a tracker URL with an unescaped & may have
been split here."

## Fields

Each field has its label, an error beside it in a `.ui-note` (`aria-invalid` on the field), and is
normalised when it is left.

- **v1 infohash**: hex or Base32, written back as lowercase hex.
- **v2 infohash**: 64 hex or the `1220…` multihash, written back as 64 lowercase hex.
- **Name** (`dn`), **Size** (`xl`, bytes; the note shows it with `formatBytes`).
- **Trackers**, **Web seeds**, **Peers**: textareas, one per line, blank lines ignored. A tracker
  must be an absolute URL ("Line 2 is not a URL."); a scheme other than `http`, `https`, `udp` or
  `wss` is a warning, not an error ("Few clients know ftp:"). Web seeds must be `http` or `https`.
- **Select only** (`so`).
- Folded under **More**: exact and acceptable sources, keywords, and other parameters as raw
  `key=value` lines, written exactly as typed.

At least one infohash is needed ("Enter a v1 or v2 infohash."). Empty fields are left out of the
link.

## The link

The link is built in one order, so the same torrent always gives the same text:
`xt` (`btih`, then `btmh`), `dn`, `xl`, `tr`…, `ws`…, `xs`…, `as`…, `x.pe`…, `kt`, `so`, then
other parameters in the order they came. Every value is encoded with `encodeURIComponent`, so a
space is `%20` and a tracker is `udp%3A%2F%2F…`; the `xt` values are ASCII and written with their
colons. `kt` joins its words with `+`. Other parameters are written byte for byte as read. Hex is
lowercase; Base32 is RFC 4648, uppercase, unpadded. Reading the built link gives the same fields,
and building them again gives the same link.

## Torrent files

A file up to 64 MiB is read whole (the limit Digests uses); a larger one is "Torrent files must be
64 MiB or smaller.". The input's note shows "Reading…" while it is read and hashed.

The bencode reader ([BEP 3](https://www.bittorrent.org/beps/bep_0003.html)) works on the bytes and
records where each value starts and ends. Strict: integers have no leading zeros and no `-0`;
string lengths fit in the file; nesting deeper than 64 is refused; the root is a dictionary with an
`info` dictionary. Each error names its byte offset: "Not a torrent: expected a dictionary at byte
0.", "Bad integer at byte 1204.", "String at byte 88 runs past the end.". Duplicate keys are an
error. Keys out of order and bytes after the root are warnings, since the hash is unaffected.

The infohash is the hash of the `info` value's bytes exactly as they are in the file, never of a
re-encoding: SHA-1 for v1 and SHA-256 for v2, with `digest` from `@tools/bytes`. The version is
read from `info`: `meta version` 2 with `pieces` is **hybrid** (both hashes, which are the same
bytes hashed twice), 2 alone is **v2**, absent is **v1** ("Unknown meta version 3." otherwise).

The Torrent card shows the version, name, total size, file count, piece length and piece count,
private, trackers by tier (`announce-list`, else `announce`), web seeds (`url-list`), created by,
creation date (`YYYY-MM-DD HH:MM:SS UTC`), comment and `source`. Each is plain text: URLs are not
links. Checks shown as warnings: v1 `pieces` not a multiple of 20 or not matching the size and piece
length; a v2 piece length that is not a power of two of at least 16 KiB; a hybrid whose v1 file
list and v2 file tree disagree, padding files aside; a path with an empty, `.` or `..` part. A
private torrent notes "Private: clients use only its trackers, so a link without trackers finds no
peers."

Files are a table: index, path, size. v1 files are numbered in `files` order with padding files
(`attr` holding `p`, or under `.pad/`) counted, as clients number them for `so`, but hidden behind
"Show N padding files"; v2 files follow the file tree's key order. Each row has a checkbox, labelled
with its path, that fills Select only. Up to 500 rows are drawn; past that, a filter on path shows
"500 of 12,340 shown". Text is read as UTF-8; `name.utf-8` and `path.utf-8` win where present;
otherwise an `encoding` the browser's `TextDecoder` knows (`gbk`, `shift_jis`) is used; otherwise
bytes are shown with `�` and the row is marked "not UTF-8".

The fields are filled from the torrent: both infohashes as they apply, the name, every tracker in
tier order with repeats dropped, and the web seeds. `xl` is left empty, as most clients leave it.

## Batch

One textarea, one item a line (blank lines skipped), and torrent files opened or dropped (several
at once, 500 at most, each up to 64 MiB, read one after another). Output is chosen in a `.ui-seg`:
**Link**, **Minimal link**, **v1 hex**, **v1 Base32**, **v2 hex**. The result is a read-only
textarea of the items that converted, in order, with Copy and "41 converted, 2 errors"; errors are
listed below by line or file name: "Line 4: An infohash is 40 hex…", "Line 9: v2 only; it has no
v1 infohash.". Up to 10,000 lines.

## Storage

- `tools.magnet.prefs` in localStorage: `{ base32: boolean = false, keepUnknown: boolean = true }`,
  read field by field, anything missing or of the wrong type taking its default.
- The tab's draft (`readDraft` / `writeDraft("magnet", 1, …)`), saved as typing pauses and as the
  page is left: `view`, `input`, the fields, `torrentName`, `batchInput` and `batchOutput`. Torrent
  bytes and the parsed file list are not kept; after a reload the Torrent card shows the name and
  "Open it again to inspect." while the fields it filled remain.
- Help's open state, per tab, by `bindToolHelp`.

Until the app is released, a draft or prefs it cannot read is set aside with a message asking to
clear this app's storage; nothing is migrated.

## Privacy and offline

No request is ever made: no tracker scrape, DHT lookup, metadata fetch or favicon. The page
works offline once the site worker has cached it. Web Crypto needs HTTPS or localhost; elsewhere,
hex and Base32 conversion still work and a torrent file says "Web Crypto needs HTTPS or
localhost in this browser.".

## Accessibility

Every field has a visible label; errors are tied to fields with `aria-describedby`. The input's
note and the batch count are `role="status"`. The file table has a caption and column headers.
Copy buttons say what they copy ("Copy v1 Base32"). Everything is reachable by keyboard, and Esc
closes Settings and Help.

## Build

- `apps/magnet/src/lib/base32.ts`: RFC 4648 encode and decode.
- `lib/infohash.ts`: bare values and the forms (hex, Base32, multihash, truncated).
- `lib/magnet.ts`: `parseMagnet(text)` → fields, notes and errors; `buildMagnet(fields, prefs)`;
  `so` reading and writing.
- `lib/bencode.ts`: a decoder returning values with byte spans; dictionary keys stay bytes.
- `lib/torrent.ts`: `readTorrent(bytes)` → version, hashes, metadata, files, warnings.
- `lib/batch.ts`: lines and files to output lines and errors.
- `main.ts`: the page. No `@tools/editor`: plain textareas suffice.

From `@tools/bytes`: `toHex`, `fromHex`, `textFromBytes`, `utf8`, `digest`. From `@tools/ui`:
`bindToolHelp`, `bindMenu`, `bindSwitch`, `isOn`, `setOn`, `byId`, `copyText`, `pickFiles`,
`onFileDrop`, `formatBytes`, `debounce`, `readStored`, `writeStored`, `readDraft`, `writeDraft`,
`showMessage`, `registerServiceWorker`. Base32 and bencode stay in the app until a second app needs
them, then move to `@tools/bytes`.

Budget: like Codes and Tasks, which are 21–24 KiB gzip without the editor; `jsBudget` starts at
`{ entryGzip: 24, totalGzip: 24 }`.

## Testing

- `base32.test.ts`: the RFC 4648 vectors (`""`, `f`… `foobar`), case, and rejected characters.
- `infohash.test.ts`: each bare form, both v1 forms of one hash round-tripping, the MD5 hint.
- `magnet.test.ts`: BEP 9 and BEP 53 examples; keys in upper case and numbered; `%3A` in `xt`;
  `+` in `dn` against `tr`; bad percent-encoding; non-UTF-8 `dn`; repeated and conflicting `xt`;
  hybrid; a tracker split at `&`; unknown keys kept raw. Build → parse → build is byte for byte
  stable over every case, in both v1 encodings.
- `bencode.test.ts`: each error with its offset, depth limit, spans of nested values.
- `torrent.test.ts`: fixtures made in the test by a small bencode encoder (v1 single file, v1 with
  padding, v2, hybrid, private, legacy `encoding`, unsorted keys); the hash is checked against
  the `info` bytes encoded separately, and a torrent with keys out of order checks that the hash
  follows the file's bytes, not a re-encoding. Two real torrents committed under `lib/fixtures/`
  (a v1 and libtorrent's v1/v2 hybrid test torrent) are checked against their published magnet
  links.
- `catalog.test.ts`, as every app.

## Scope boundaries

Not a torrent client: no downloading, peers, tracker queries or seeding. It does not make a
`.torrent` file (that needs the content), fetch metadata for a magnet link, or check pieces
against content. Hashing ordinary files is Digests.

## Decisions

- **Torrent inspection ships in the first release.** Computing an infohash correctly is most of
  why people reach for such a tool, it is a bencode reader and one `digest` call over a byte span,
  and an infohash pasted without its torrent is the part most often got wrong.
- **Input, fields and link, one way.** The input is read into fields and the fields build the link.
  Codec's every-field-rewrites-the-others would rewrite a pasted link under the cursor;
  keeping the input as pasted lets it be compared with the canonical link.
- **One canonical order and full percent-encoding**, so two links for the same torrent compare
  equal as text; parsers in every major client read `%3A` and `%2F`.
- **`+` is a space in `dn` and `kt` only**, matching what clients write and read there, while a
  `+` in a tracker URL stays a plus. Output never writes `+` for a space.
- **Hex by default for v1**: it is what clients and sites show; Base32 is a setting, not a field.
- **Conflicting hashes are errors, unknown keys are kept**: one link names one torrent, but unknown
  parameters may matter to the client that made them.
- **Batch ships**: it reuses the same parser and builder, and lists of hashes are a common input.
- **Codes is the one hand-off**, for a QR code to scan into a phone's client. Digests and Codec are
  not linked: an infohash is not a file digest, and suggesting so is the confusion this app avoids.
- **URLs are never links**, so nothing in a torrent can make the page leave or contact a tracker.
- **No editor**: the inputs are single values and lists, and CodeMirror would multiply the budget.

## Later

- An "Open in client" link (`magnet:` href).
- Default trackers to add to every link, as a setting.
- Verify v2 `piece layers` against each file's `pieces root`.
- Base32 in Codec, at which point Base32 moves to `@tools/bytes`.
