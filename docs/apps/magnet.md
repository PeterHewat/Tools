# Magnet

Not built yet. Status and build order are on the [roadmap](../README.md).

Read, check and build magnet links, convert torrent infohashes between their forms, and inspect a
`.torrent` file: its files, pieces and trackers, and the infohash computed from it.

The input is a torrent **infohash**, the hash of a torrent's `info` dictionary, not a hash of a
downloaded file; that is what [Digests](digests.md) is for. A hash alone makes a minimal magnet
link but cannot recover a name or trackers. Everything happens in the page: the app never contacts
a tracker, the DHT or a peer, and never fetches metadata.

Catalog entry: slug `magnet`, name **Magnet**, no `title` (the name is not an abbreviation), blurb
"Inspect torrent files and convert infohashes and magnet links, v1, v2 and hybrid.", tags
`magnet`, `torrent`, `infohash`, `bittorrent`, `developer`; `art: true`, `status: "beta"`,
`listed: true`. `compactHome`, `compactHeader` and `jsBudget` are set from the built app (see
[Screen](#screen) and [Build](#build)).

## Screen

The header holds, right after the catalog's start ("‹ Tools Magnet" and the `beta` badge), a
`.ui-seg` of two views, **Link** (which a new tab opens on) and **Batch**, then in
`.ui-header-end` the Settings cog (`bindMenu`), the theme switch and Help
(`bindToolHelp("magnet")`, a `.ui-dock`). The view is kept in the tab's draft.

**Link** has four cards (`.ui-card`, headings in `.ui-row`, counts and errors in `.ui-note`).
From 900px they sit in two columns: Input and Fields on the left, Link and Torrent on the right.
Below that they are one column in the order Input, Link, Fields, Torrent, so the result stays
near what was pasted.

- **Input**: a textarea for a magnet link, a bare infohash or `urn:btih:`/`urn:btmh:` value, with
  "Open torrent" (`pickFiles(".torrent,application/x-bittorrent")`) and drop anywhere on the page
  (`onFileDrop`). A note says what was read: "Magnet link · 3 trackers", "v1 infohash (Base32)",
  or for a torrent its name and content size, "ubuntu-24.04.iso · 6.1 GB" (the size of the
  `.torrent` itself is not shown). Reading the input, as typing pauses (`debounce`, 150 ms),
  replaces the fields; emptying it clears the fields and the link. Opening a torrent clears the
  textarea, and the note shows the torrent; typing afterwards replaces the fields again. When
  several files are dropped, the first is read and the note adds "3 files: use Batch for several".
- **Fields**: what the link holds, editable (see [Fields](#fields)). Editing a field rebuilds the
  link and leaves the input as written; the input's note then reads "Fields edited since".
- **Link**: the canonical magnet link in a read-only wrapping textarea with Copy (`copyText`) and
  its length, "Copy minimal" (the `xt` parameters alone), and **QR code**, which writes the
  [Codes](codes.md) draft for this tab as plain text holding the link (`type: "text"`,
  `text-content`), keeping that draft's other fields (starting from `{}` when `readDraft`
  returns an error), and follows a plain link to `../codes/`. A link too long for a QR code gets
  Codes' own "too long" message; Help suggests Copy minimal. Below, each infohash form with its own
  Copy: v1 hex, v1 Base32, v2 hex, v2 multihash (`1220…`) and v2 truncated (the first 20 bytes,
  which trackers, the DHT and the peer handshake use for a v2 torrent). A form that does not apply
  is left out. While any field has an error, the card says "Fix the fields marked above." and
  shows no link.
- **Torrent**: shown only after a `.torrent` file is read (see [Torrent files](#torrent-files)).

The phone header follows the shared levels. "Tools" drops first, at `compactHome`, and the start
reads "‹ Magnet"; then the name and badge go at `compactHeader`, and it reads "‹". The `beta`
badge is part of the width measured. Both numbers are measured by hand on the built app and
written into the catalog. Nothing folds into a "⋯" menu: at 320px "‹", the two views, Settings,
theme and Help fit in one row.

Settings holds one switch (`.ui-switch`), for the whole app: **Base32 for v1** (off: the link
carries `urn:btih:` in lowercase hex; on: uppercase Base32).

Help says that a bare 40-hex value is read as a v1 infohash: a v2 hash truncated to 20 bytes looks
the same and cannot be told apart, so a truncated v2 hash should be pasted as its full 64 hex or
`urn:btmh:` form.

## Reading input

The input is trimmed; empty input clears the fields and the link. Anything not starting `magnet:`
(in any case) is read as a bare value; the whole value has white space removed first.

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
("A magnet link starts magnet:?"). An unescaped `#` ends the link, as it ends any URI: the
fragment is dropped with a note, "Text after # was dropped; a # in a value is written %23.". The
query is split on `&`; an empty piece is skipped. Each piece splits at its first `=`; a piece with
no `=` is "Parameter N has no value.". Known keys are read in any case and written in lower case,
and a numbered key (`tr.1`, `xt.2`) is read as its base key.

A known key's value is percent-decoded to bytes with `fromUrl` from `@tools/bytes` (`%XX` to a
byte, any other character to its UTF-8, so characters outside ASCII pasted as they are, an IRI,
are accepted) and read as strict UTF-8 (`textFromBytes`). `%` not followed by two hex digits is
"Bad percent-encoding in tr: %4G", and bytes that are not UTF-8 are "dn is not valid UTF-8 after
decoding.". In `dn` and `kt` a raw `+` becomes a space before percent-decoding, so `%2B` survives
as a plus; in every other value a `+` stays a plus.

| Key    | Meaning                                                               | Rule                                                                        |
| ------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `xt`   | exact topic                                                           | `urn:btih:` + a v1 hash, `urn:btmh:` + a v2 multihash; see below.           |
| `dn`   | display name                                                          | First one kept; more are noted "2 names; kept the first."                   |
| `xl`   | exact length                                                          | Decimal bytes, no sign or leading zeros, up to 2^53 − 1.                    |
| `tr`   | tracker                                                               | A list in order; exact repeats dropped and counted.                         |
| `ws`   | web seed                                                              | A list, as `tr`.                                                            |
| `xs`   | exact source, `as` acceptable source                                  | Lists, as `tr`.                                                             |
| `x.pe` | peer address                                                          | `host:port`, `a.b.c.d:port` or `[v6]:port`, port 1–65535.                   |
| `kt`   | keywords                                                              | Split on spaces, so a raw `+` separates words and `%2B` stays in one.       |
| `so`   | select only ([BEP 53](https://www.bittorrent.org/beps/bep_0053.html)) | Zero-based file indices and inclusive ranges, `0,2,4-6`, sorted and merged. |

`ws`, `xs`, `as` and `kt` come from the general magnet URI scheme, not from a BEP.

The `urn:` prefixes are read in any case. Another multihash code than `1220` is "Only SHA-256
multihashes (1220…) are BitTorrent v2.". Other URNs (`urn:sha1:`, `urn:ed2k:`) are kept under
other parameters with a note. A mutable torrent's link
([BEP 46](https://www.bittorrent.org/beps/bep_0046.html): `xs=urn:btpk:` and no `xt`) is "Mutable
torrents (BEP 46) are found through the DHT; this app reads fixed infohashes only.". Otherwise,
with no `btih` or `btmh` at all the link is "No BitTorrent infohash in xt.". A bad `so`, or a range
running backwards, is "so must be indices like 0,2,4-6.".

One `btih` and one `btmh` at most: repeats of the same hash collapse, and two different ones are
"Two different v1 infohashes; a magnet link names one torrent.". Both together are a hybrid
torrent; nothing in the link proves they belong together, and the note says so. Any other key is
kept under other parameters exactly as read: neither key nor value is percent-decoded or re-cased.
When one looks like part of a tracker URL split at an unescaped `&` (it follows a `tr` holding
`?`), the note says "uk: a tracker URL with an unescaped & may have been split here."

## Fields

Each field has its label, an error beside it in a `.ui-note` (`aria-invalid` on the field), and is
normalised when it is left.

- **v1 infohash**: hex or Base32, written back as lowercase hex.
- **v2 infohash**: 64 hex or the `1220…` multihash, written back as 64 lowercase hex.
- **Name** (`dn`), **Size** (`xl`, bytes; the note shows it with `formatBytes`).
- **Trackers**, **Web seeds**, **Peers**: textareas, one per line, blank lines ignored. A tracker
  must be an absolute URL ("Line 2 is not a URL."); a scheme other than `http`, `https`, `udp` or
  `wss` is a warning, not an error ("Few clients know ftp:"). Web seeds must be `http` or `https`.
- **Select only** (`so`). For a v2-only torrent its note says "File numbers for a v2-only torrent
  differ between clients." (see [Torrent files](#torrent-files)).
- Folded under **More**: exact and acceptable sources, keywords, and other parameters as raw
  `key=value` lines, which hold every parameter the app does not know and are written exactly as
  typed.

At least one infohash is needed ("Enter a v1 or v2 infohash."). Empty fields are left out of the
link.

## The link

The link is built in one order, so the same torrent always gives the same text:
`xt` (`btih`, then `btmh`), `dn`, `xl`, `tr`…, `ws`…, `xs`…, `as`…, `x.pe`…, `kt`, `so`, then
other parameters in the order they came. Every value is percent-encoded with `toUrl(utf8(value))`
from `@tools/bytes`, which keeps the characters `encodeURIComponent` keeps and writes every other
byte as `%XX`: a space is always `%20`, a plus always `%2B`, and a tracker is `udp%3A%2F%2F…`.
`kt` joins its words with a space, so they are written with `%20` too. The `xt` values are ASCII
and written with their colons. Other parameters are written exactly as read or typed. Hex is
lowercase; Base32 is RFC 4648, uppercase, unpadded. Reading the built link gives the same fields,
and building them again gives the same link.

## Torrent files

A file up to 64 MiB is read whole (the limit Digests uses); a larger one is "Torrent files must be
64 MiB or smaller.". The input's note shows "Reading…" while it is read and hashed.

The bencode reader ([BEP 3](https://www.bittorrent.org/beps/bep_0003.html)) works on the bytes and
records where each value starts and ends. Strict: integers and string lengths have no leading
zeros, and integers no `-0`; an integer beyond ±(2^53 − 1) is an error naming its key ("creation
date is too large to read exactly."); string lengths fit in the file; a dictionary key that is not
a string is an error; nesting deeper than 64 is refused; the root is a dictionary with an `info`
dictionary. Each error names its byte offset: "Not a torrent: expected a dictionary at byte 0.",
"Bad integer at byte 1204.", "String at byte 88 runs past the end.". A duplicate key is an error
for the metadata, but the infohash is still shown, since it hashes the bytes as they are. Keys out
of order and bytes after the root are warnings, since the hash is unaffected.

The infohash is computed for any `info` dictionary, from the `info` value's bytes exactly as they
are in the file, never a re-encoding: SHA-1 for v1 and SHA-256 for v2, with `digest` from
`@tools/bytes`. The version is told by the keys in `info`: `pieces` with `length` or `files` is v1;
`meta version` 2 with `file tree` is v2; both is **hybrid** (both hashes, which are the same bytes
hashed twice). Missing or invalid required keys and an unknown `meta version` ("Unknown meta
version 3.") are warnings, not errors, so the hash is still shown.

The Torrent card shows the version, name, total size (padding files excluded), file count, piece
length and piece count, private, trackers by tier (`announce-list`, else `announce`), web seeds
(`url-list`, [BEP 19](https://www.bittorrent.org/beps/bep_0019.html), a single string or a list),
created by, creation date (`YYYY-MM-DD HH:MM:SS UTC`), comment and `source`. Each is plain text:
URLs are not links. The piece count for v1 and hybrid is the length of `pieces` ÷ 20; for v2 it is
the sum over files of ceil(length ÷ piece length). A torrent is private only when `private` is
exactly `i1e`; any other value is a warning. A `creation date` out of range (negative, or after
9999-12-31 and so likely in milliseconds) shows the raw integer and a warning.

Checks shown as warnings: v1 `pieces` not a multiple of 20 or not matching the size and piece
length; a v2 piece length that is not a power of two of at least 16 KiB; a v2 file larger than the
piece length with no `piece layers` entry, or one of the wrong length; a hybrid whose v1 file list
and v2 file tree disagree, padding files aside; and a path that is an empty list, or has a part
that is empty, `.`, `..`, not a string, or holds `/` or `\`. A private torrent notes "Private:
clients use only its trackers, so a link without trackers finds no peers."

Files are a table: index, path, size. A padding file is one whose `attr`
([BEP 47](https://www.bittorrent.org/beps/bep_0047.html)) contains `p`, or whose name starts with
BitComet's legacy `_____padding_file_`. For v1 and hybrid torrents the index is the file's place
in the v1 file list, padding files counted, as `so` numbers them (BEP 52 requires a hybrid's padding
files to match its file tree); padding files are hidden behind "Show N padding files". For v2-only
torrents files are numbered in file-tree order, which clients do not agree on. Each row has a
checkbox, labelled with its path, that fills Select only. Up to 500 rows are drawn; past that, a
filter on path shows "500 of 12,340 shown".

Names and paths are decoded in order: a `name.utf-8` or `path.utf-8` key where present; else the
plain key if it is valid UTF-8; else an `encoding` other than UTF-8 that the browser's
`TextDecoder` knows (`gbk`, `shift_jis`); else UTF-8 with `�` for bad bytes and the row marked
"not UTF-8".

The fields are filled from the torrent: both infohashes as they apply, the name, every tracker in
tier order with repeats dropped, and the web seeds. `xl` is left empty, as most clients leave it.

## Batch

One textarea, one item a line (blank lines skipped), and torrent files opened
(`pickFiles(".torrent,application/x-bittorrent", true)`) or dropped, each up to 64 MiB, read one
after another. Up to 10,000 lines and 500 files are converted; the rest are refused with a count
("1,200 lines over the limit were not read."). Output is chosen in a `.ui-seg`: **Link**,
**Minimal link**, **v1 hex**, **v1 Base32**, **v2 hex**. The result is a read-only textarea of the
items that converted, lines first and then files in the order they were read, with Copy and "41
converted, 2 errors"; errors are listed below by line number or file name: "Line 4: An infohash is
40 hex…", "Line 9: v2 only; it has no v1 infohash.", "ubuntu.torrent: Bad integer at byte 1204.".

## Storage

- `tools.magnet.prefs` in localStorage: `{ base32: boolean = false }`, read field by field,
  anything missing or of the wrong type taking its default. Reading it never fails.
- The tab's draft (`readDraft` / `writeDraft("magnet", 1, …)`), saved as typing pauses and as the
  page is left: `view`, `input`, the fields, `torrentName` and `batchInput`. The batch output is
  not kept; it is worked out again on load. Torrent bytes and the parsed file list are not kept;
  after a reload the Torrent card shows the name and "Open it again to inspect." while the fields
  it filled remain. When the draft is still over 2 MB, the page shows Codes' "Draft could not be
  remembered (storage unavailable or over 2 MB)." message.
- Help's open state, per tab, by `bindToolHelp`.

Until the app is released, only the draft fails closed: a draft `readDraft` cannot read shows its
error, asking to clear this app's storage, and the page does not save over it, as Codes does.
Nothing is migrated.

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
- `main.ts`: the page. No `@tools/editor`: plain textareas suffice. A torrent is read with a size
  check and `file.arrayBuffer()`.

From `@tools/bytes`: `toHex`, `fromHex`, `textFromBytes`, `utf8`, `digest`, `fromUrl`, `toUrl`.
From `@tools/ui`: `bindToolHelp`, `bindMenu`, `bindSwitch`, `isOn`, `setOn`, `byId`, `copyText`,
`pickFiles`, `onFileDrop`, `formatBytes`, `debounce`, `readStored`, `writeStored`, `readDraft`,
`writeDraft`, `showMessage`, `registerServiceWorker`. Base32 and bencode stay in the app until a
second app needs them, then move to `@tools/bytes`.

Beyond the app, the build touches:

- `@tools/bytes`: `fromUrl` and `toUrl` move there from Codec's `lib/convert.ts`, unchanged.
- Codec: `lib/convert.ts` imports `fromUrl` and `toUrl` from `@tools/bytes`.
- `@tools/ui`: `formatBytes` gains GB and TB steps. Digests' output is unchanged, since its files
  stay under 64 MiB.
- `docs/apps/codes.md` gains a line that Magnet opens it, beside the other apps that do.

Budget: Codes is 21 KiB and Tasks 22 KiB gzip without the editor (Time 24); `jsBudget` starts at
`{ entryGzip: 24, totalGzip: 24 }` and is set from the measured build.

## Testing

- `base32.test.ts`: the RFC 4648 vectors (`""`, `f`… `foobar`), case, and rejected characters.
- `infohash.test.ts`: each bare form, both v1 forms of one hash round-tripping, the MD5 hint.
- `magnet.test.ts`: BEP 9 and BEP 53 examples; keys in upper case and numbered; `%3A` in `xt`;
  a raw `+` and `%2B` in `dn` and `kt` against `tr`; bad percent-encoding; non-UTF-8 `dn`;
  repeated and conflicting `xt`; hybrid; a BEP 46 link; a `#` fragment; a tracker split at `&`;
  unknown keys kept exactly as read. Build → parse → build is byte for byte stable over every case,
  in both v1 encodings.
- `bencode.test.ts`: each error with its offset, leading zeros in a string length, an integer past
  2^53 − 1, a non-string key, a duplicate key with the hash still given, depth limit, spans of
  nested values.
- `torrent.test.ts`: fixtures made in the test by a small bencode encoder (v1 single file, v1 with
  BEP 47 and BitComet padding, v2, hybrid, private and a `private` other than `i1e`, a creation
  date in milliseconds, legacy `encoding`, unsorted keys, missing required keys, bad path parts, a
  v2 file without `piece layers`); the hash is checked against the `info` bytes encoded
  separately, and a torrent with keys out of order checks that the hash follows the file's bytes,
  not a re-encoding. Two real torrents committed under `lib/fixtures/` (a v1 and libtorrent's
  v1/v2 hybrid test torrent) are checked against their published magnet links.
- `batch.test.ts`: the order of lines and files, errors by line and file name, the line and file
  limits.
- `packages/bytes`: Codec's tests of `fromUrl` and `toUrl` move with them to its `index.test.ts`.
- `packages/ui`: `formatBytes` at each step up to TB.
- `catalog.test.ts`, as every app.

## Scope boundaries

Not a torrent client: no downloading, peers, tracker queries or seeding. It does not make a
`.torrent` file (that needs the content), fetch metadata for a magnet link, resolve a mutable
torrent (BEP 46), or check pieces against content. Hashing ordinary files is Digests.

## Decisions

- **Torrent inspection ships in the first release.** Computing an infohash correctly is most of
  why people reach for such a tool, it is a bencode reader and one `digest` call over a byte span,
  and an infohash pasted without its torrent is the part most often got wrong.
- **Input, fields and link, one way.** The input is read into fields and the fields build the link.
  Codec's every-field-rewrites-the-others would rewrite a pasted link under the cursor;
  keeping the input as pasted lets it be compared with the canonical link.
- **One canonical order and full percent-encoding**, so two links for the same torrent compare
  equal as text. Percent-decoding is the URI rule, which magnet parsers apply.
- **`+` is a space in `dn` and `kt` only, and output never writes one.** Clients disagree on `+`
  and BEP 9 says nothing, so a raw `+` is read as a space only where names and keywords are, before
  decoding so `%2B` survives. Output writes `%20` and `%2B`, which every reader agrees on.
- **Percent-coding is shared with Codec.** AGENTS.md moves code to `packages/` once a second app
  needs it; Codec's `fromUrl` and `toUrl` read and write exactly what Magnet does, so both move to
  `@tools/bytes`. Digests' file reading stays: Magnet's is only a size check and `arrayBuffer()`.
- **`formatBytes` gains GB and TB**: a torrent's content is often gigabytes, and "5120 MB" is hard
  to read.
- **No `title`, and the views beside the name.** Magnet is not an abbreviation. "Tools" drops
  before the name, the badge counts in the width, and the widths are measured on the built app.
- **Hex by default for v1**: it is what clients and sites show; Base32 is a setting, not a field.
- **A 40-hex value is v1.** A truncated v2 hash is the same length and cannot be told apart; Help
  says so rather than guessing.
- **Conflicting hashes are errors, unknown keys are kept as read**: one link names one torrent,
  but unknown parameters may matter to the client that made them, so they are not decoded or
  re-cased. They always sit under More, editable, so no setting turns them off.
- **Only cited BEPs are cited.** BEP 19 covers `url-list` in torrent files; `ws`, `xs`, `as` and
  `kt` come from the general magnet scheme.
- **A `#` ends the link**, as in any URI; dropping the fragment with a note is clearer than
  guessing it belonged to a value.
- **Mutable torrents are out of scope**: a BEP 46 link has no infohash until the DHT is asked, and
  the app asks nothing.
- **Version by keys, hash always.** v1, v2 and hybrid are told by their required keys; a missing
  key or unknown `meta version` is a warning, because the infohash of the bytes is still right.
- **Strict bencode, but the hash survives.** Leading zeros, unsafe integers and non-string keys are
  errors, as no correct encoder writes them; a duplicate key spoils the metadata but not the hash
  of the bytes, so the hash is shown.
- **`private` means `i1e`** and a bad `creation date` shows its raw integer: the card reports what
  the file says and warns, rather than guessing.
- **`so` follows the v1 file list** for v1 and hybrid torrents, padding included, as clients do and
  BEP 52 keeps consistent. A v2-only torrent has no agreed numbering, so the field says so.
- **Padding is BEP 47's `p` and BitComet's names**: the two kinds found in real torrents. Total size
  leaves them out.
- **v2 piece layers are checked for presence and length now**; Merkle verification is later work.
- **One torrent in Link, many in Batch.** Dropping several files on Link reads the first and points
  to Batch. Batch caps at 10,000 lines and 500 files so a stray paste cannot hang the page.
- **The input note shows content size**, which is what a person compares; the `.torrent` file's
  own size says nothing useful.
- **Batch ships**: it reuses the same parser and builder, and lists of hashes are a common input.
- **Only the draft fails closed.** Prefs are read field by field and cannot fail; a draft that
  cannot be read is left alone, as in Codes. The draft keeps the batch input, not its output, which
  is recomputed and would double its size.
- **Codes is the one hand-off**, for a QR code to scan into a phone's client. Digests and Codec are
  not linked: an infohash is not a file digest, and suggesting so is the confusion this app avoids.
  The hand-off keeps Codes' other fields and leaves "too long" to Codes, which already says it.
- **URLs are never links**, so nothing in a torrent can make the page leave or contact a tracker.
- **No editor**: the inputs are single values and lists, and CodeMirror would multiply the budget.
- **Budget from measurement**: it starts at 24 KiB, the top of Codes', Tasks' and Time's range, and
  is set from the built app.

## Later

- An "Open in client" link (`magnet:` href).
- Default trackers to add to every link, as a setting.
- Verify v2 `piece layers` against each file's `pieces root` (Merkle verification).
- Base32 in Codec, at which point Base32 moves to `@tools/bytes`.
