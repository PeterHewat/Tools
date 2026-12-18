# Password

Generate strong passwords, passphrases and PINs in the browser, with their strength shown plainly.

Catalog: slug `password`, name **Password**, blurb as on the
roadmap, a field of three asterisks as its icon, tags (`password`, `passphrase`, `pin`,
`generator`, `random`, `security`), `art: true`, `compactHeader: 526` (no `compactHome`),
`status: "stable"`, `listed: true`.

Generated results never leave the page. The site's page-view beacon, which every page carries,
reports the page's address and load timings, not its content. The word list is loaded from the
site itself. Help says so.

## Layout

The header holds, after "‹ Tools Password", the mode as a `.ui-seg` of three buttons —
**Password**, **Passphrase**, **PIN** — and in `.ui-header-end` the Settings cog (`.ui-menu`
with `bindMenu`), the theme switch (`#theme-toggle`) and Help (a `.ui-dock`). The theme switch
and Help are both wired by `bindToolHelp("password")`, which calls `bindThemeToggle` itself; the
app makes no second call. The page is one column, at most about 720px wide, on every screen:

1. **Results** card (`.ui-card`): heading row (`.ui-row`) with "Results", the strength (bits and
   label, as `.ui-note`) and a **Generate** button, the page's
   primary one; a strength bar under it; then the list.
2. **Options** card for the current mode.

Results come first in the DOM and on screen, so a phone opens on something to copy and the
reading order matches what is seen. There is no reordering by CSS. A script in the head reads the
mode from the prefs, so a reload shows that mode's button pressed and its options from the first
paint; the options cards are shown by `<html data-password-mode>`.

Phone header, in levels measured on the built page in Chromium and WebKit on Linux, with DejaVu
Sans, the font `system-ui` falls back to on the CI runner and wider than most desktop fonts: the
bar fits "‹ Tools Password" from 527px, so at 526px and below (`compactHeader`) it reduces to "‹". It needs 397px with the three mode buttons and 292px with the dropdown, so below 405px the
mode buttons become a `.ui-view-picker` select, as in JSON and Time. The header is one row that
never wraps. Cog, theme switch and Help stay in the bar at every width; nothing needs a "⋯" menu.

## Modes

Changing an option generates new results at once. Each mode keeps its own options; switching
mode draws fresh results and carries nothing across. A number field generates on `input` only
when its value is in range; a value that cannot be read or is out of range is marked and the old
results kept, then clamped to the limits on `change`. The slider always generates. Option fields
carry `autocomplete="off"` and `spellcheck="false"`, so Firefox's form restore cannot put them
out of step with the prefs.

**Password.** Length 4–128 (default 20), as a range slider beside a number field. The slider is
styled in the app's own CSS with the theme tokens (`accent-color: var(--accent)`). Switches
(`.ui-switch`, `bindSwitch`): **Lowercase** `a–z`, **Uppercase** `A–Z`, **Digits** `0–9`,
**Symbols**, all on by default; **Avoid look-alikes**, off; **At least one of each**, on.

A **chosen set** is one whose switch is on and which is not empty after the look-alike filter.
Only chosen sets enter the size `n`, the count `K` of sets, the inclusion–exclusion sum and the
"at least one of each" rule. The last chosen set cannot be switched off: its switch carries
`aria-disabled="true"`, ignores presses while it does, and points `aria-describedby` at a short
visible hint ("One set must stay on", a `.ui-note` beside the card's heading, so nothing in the
card moves when it shows), so keyboard and screen-reader users reach the reason. With
no chosen set (symbols the only set on, and emptied), the results say "Choose at least one
character set" and no strength is computed. With **At least one of each** on, the length minimum
is the number of chosen sets, clamped like any other limit; with at most four sets the field's
minimum of 4 already covers it, and the generator and entropy functions clamp to it as well, so
the count of valid passwords is never 0.

Symbols has an editable field holding the symbol set, default all 32 ASCII punctuation characters
``!"#$%&'()*+,-./:;<=>?@[\]^_`{|}~``. It accepts printable ASCII other than letters, digits and
space; anything else is ignored and the note beside it says so ("é and space ignored"), and
duplicates count once. The note gives the count ("32 symbols"). **Reset symbols** (`reset` icon) beside the field puts
the 32 back; it is disabled while the field holds them, and leaves the focus in the field. Look-alikes are `0 O o 1 I l |`;
with the switch on they are filtered out of every set when generating. The symbol field's text is
left alone; its note says what was left out ("31 symbols (| left out as a look-alike)").

**Passphrase.** Words 3–12 (default 6), drawn from the EFF large word list. Separator, a `.ui-seg`
of buttons named in words: **Hyphen** (default), **Space**, **Period**, **Underscore**, **None**.
**Capitalise** (off) writes each word with a capital first letter. **Add a digit** (off) appends
one digit to one word, the word and the digit chosen at random (`correct-horse7-battery`); each
switch shows a sample beside its name (`Horse`, `horse7`). **None** runs the words together and
always capitalises them (`CorrectHorse7Battery`): list words hold no capitals, so a capital starts
each word and the passphrase is read only one way, with the same bits as a separator. While None
is chosen, Capitalise shows on and is locked as the last password set is, pointing at "Capitals
mark the words" beside the card's heading; another separator gives the switch back its own
setting. Words run together without capitals are not offered: they can be read more than one way,
so the bits shown would be too high. The minimum stays 3 words (38.7 bits, labelled Weak) for sites with length caps.

**PIN.** Digits only, length 4–12 (default 6). The options card says a PIN is only as strong as
the attempt limit of whatever checks it; the strength label calls it weak, which is true offline.
No patterns (`123456`, repeats) are excluded.

## Randomness

All randomness is `crypto.getRandomValues`. `createSource(fill = crypto.getRandomValues)` returns
a buffered reader `{ nextUint32(): number }` that refills 256 values at a time, to keep calls
few. `randomBelow(n, source)` reads a `Uint32` `x` and rejects it while
`x >= 2^32 - (2^32 mod n)`, then returns `x mod n`; every value below `n` is equally likely. The
generators take the reader; tests pass a fixed `fill`. No `Math.random` anywhere in the app.

A password is `length` independent uniform picks from the union of the chosen sets (they never
overlap). With **At least one of each** on, a password missing any chosen set is thrown away whole
and drawn again. That keeps every valid password equally likely, which is what makes the exact
count below the true entropy. Placing one character from each set and shuffling is not used: it
favours some passwords over others and its entropy is hard to state. The worst case allowed (length
4, all four sets, a single symbol) keeps about 1 draw in 100, so there is no attempt limit.

A passphrase is `words` independent uniform picks from the list (repeats allowed), then, with
**Add a digit**, a uniform word position and a uniform digit. A PIN is `length` uniform digits.

## Strength

Strength is the entropy of the generator for the current options — what an attacker who knows the
options must search — not a guess from the text. It is the same for every result, so it is shown
once, in the Results heading: bits to one decimal, then a label. The final total is rounded down,
`Math.floor(x * 10 + 1e-9) / 10`, so it is never overstated; the epsilon keeps exact values such as
120 from showing as 119.9. The label is taken from the shown, rounded-down number, so the two
always agree.

- **Password**, `n` = total characters across chosen sets, `L` = length: without "at least one of
  each", `L · log2(n)`. With it, the count of valid passwords by inclusion–exclusion over the chosen
  sets `K` with sizes `n_i`: `N = Σ_{S ⊆ K} (−1)^|S| · (n − Σ_{i∈S} n_i)^L`, and the entropy is
  `log2(N)`. At most 16 terms, computed in `BigInt` (`94^128` is about `2^839`); `log2` of a
  `BigInt` takes its bit length `b` and the top 53 bits: `(b − 53) + log2(Number(N >> (b − 53)))`.
  `log2Big(0n)` throws; the UI never calls it with 0, since the count over chosen sets is never 0.
  Defaults show 130.9 bits; without the rule, `20 · log2(94)` = 131.09, shown 131.0.
- **Passphrase**: `words · log2(7776)` (12.92 bits a word, as `log2 7776` = 12.9248; 77.5 for six).
  Capitalise adds 0 bits — it is the same for every word. Add a digit adds `log2(10 · words)`,
  since each position and digit gives a different string: for six words 77.549 + 5.907 = 83.456,
  shown 83.4. Four EFF words contain a hyphen (`drop-down`, `felt-tip`, `t-shirt`, `yo-yo`);
  none splits into two list words, so the hyphen separator adds no ambiguity. Run together
  (None), every word starts with a capital and holds no other, so the words are found again
  exactly and the bits are the same.
- **PIN**: `L · log2(10)`.

Labels, for an attacker making 10^12 guesses a second offline (a few current GPUs against a fast
unsalted hash such as MD5 or NTLM): **Weak** below 50 bits (under 10 minutes on average, half the
full search), **Fair** 50 to below 72, **Strong** 72 to below 100 (about 75 years on average at
72), **Very strong** 100 and up. The bar fills to 128 bits and is coloured `--danger`, `--warn`,
`--ok`, `--ok`; the label is always written, so colour is never the only cue. Help states the
assumption.

The note reads "130.9 bits, Very strong". The bits and label follow the slider at every step,
but the strength note announces only once the slider settles, not at every step: its visible text
is `aria-hidden`, and a visually hidden copy inside the same `role="status"` note is written at
once for any other change, and 500ms after the slider stops (`debounce`), whether it moves by
pointer or by arrow keys.

## Results

Five results by default (Settings: 1, 5 or 10). Each row is a list item holding the result in a
`<code>` element (`--mono`, wraps anywhere, `user-select: all` and `-webkit-user-select: all` so
one click selects it whole), a copy button (`copy` icon, `copyText`), a **Spell** button and its
own small message element. Results are never form fields, so password managers do not offer to
save them. Generate draws a fresh set, and so does changing the count; the page draws one on every
load.

Copy says "Copied" for a second over the end of the text beside it, so the row never changes height;
"Copy blocked: the text is selected." takes a line of its own under the text, which it must not hide,
and stays until the next copy or new results.

Pressing **Generate** rolls: about twenty other sets, drawn by the same generator, flash by in the
rows over a little more than a second, slowly at first, then fast, then slowly again, and stop at the
new results. The results are drawn before the roll starts and only the text on show changes, so a
press on a row (Copy, Spell, the text itself) stops the roll at once and acts on what then stays.
Each row keeps its final height while it rolls, so nothing below moves as passphrases of different
lengths go by. Only Generate rolls: changing an option or the mode shows its results at once, and
ends a roll under way. With reduced motion asked for, there is no roll.

With **Colour characters** on (Settings, default on), digits take `--accent` and symbols `--violet`;
letters stay `--text`. Turning it on or off recolours the results in place, without drawing new ones; an open Spell and
a row's message stay. Colour
is an aid, not the only cue: Spell writes the result out below the row, as an `<ol>` a screen reader
reads item by item, each item drawn as a small box. A password or PIN is spelt character by
character ("capital A, b, seven, hash"); a passphrase word by word ("Correct, hyphen, horse, seven,
…"). Spell is a toggle with `aria-expanded`, closed by default, and closes when the results change.

**Hide results** (Settings, default off) is for a screen others can see. Each result shows as
twelve dots whatever its length, muted and not selectable, with a visually hidden "Hidden" for a
screen reader. Copy still copies the result; a refused copy selects nothing and says "Copy
blocked: show it to select it." Each row gains an eye button (`aria-pressed`, "Show result 2")
that shows that row's result, coloured as usual, until it is pressed again or new results are
drawn; Spell is disabled while its row is hidden and closes when the row hides again. The roll
leaves hidden rows' dots in place, so nothing flashes by. Turning the switch on or off redraws
the rows for the same results, every row hidden or every row shown.

The results list is not a live region: generating does not read every password aloud. Instead
Generate announces "5 new passwords" (or passphrases, PINs) in the results' status element,
visually hidden, written once the roll stops, a moment after it is cleared, so a second press is announced again. An
option change clears it. The
strength note is `role="status"` too.

Copy writes the plain text with the Clipboard API. Its button is named for its row ("Copy result
2"), and so is Spell, so a screen reader can tell the rows' buttons apart. Its outcome goes in that
row's message element ("Copied", or, when the browser refuses, "Copy blocked: the text is selected.",
with the result selected). The message clears on the next generate; the strength note is never
overwritten. The app does not clear the clipboard later: a page cannot clear it once closed or in
the background, cannot tell whether the clipboard still holds its text, and clipboard managers keep
their own history. Help says so rather than promising it.

## What is kept

`tools.password.prefs` in localStorage, through `readStored` / `writeStored` from `@tools/ui` as
Time's `prefs.ts` does, read field by field with a default for anything missing or of the wrong
type, and clamped to the limits above:

| Field                              | Type                                      | Default    |
| ---------------------------------- | ----------------------------------------- | ---------- |
| `mode`                             | `"password"` \| `"passphrase"` \| `"pin"` | `password` |
| `length`                           | integer 4–128                             | 20         |
| `lower` `upper` `digits` `symbols` | boolean                                   | true       |
| `symbolSet`                        | string, filtered as in the field          | all 32     |
| `avoidLookAlikes`                  | boolean                                   | false      |
| `eachSet`                          | boolean                                   | true       |
| `words`                            | integer 3–12                              | 6          |
| `separator`                        | `"-"` \| `" "` \| `"."` \| `"_"` \| `""`  | `-`        |
| `capitalise` `number`              | boolean                                   | false      |
| `pinLength`                        | integer 4–12                              | 6          |
| `count`                            | 1 \| 5 \| 10                              | 5          |
| `colour`                           | boolean                                   | true       |
| `hide`                             | boolean                                   | false      |

If no set reads as chosen, the four set switches return to their defaults. The Help dock's open
state is kept per tab by `bindDock`. Nothing else is stored: results live only in the page's
memory. There is no draft (`writeDraft` is not used), nothing in the URL or history, nothing in
the title, and nothing in IndexedDB or the service worker's cache, which holds only the app's
files.

Password is released, so `tools.password.prefs` is on AGENTS.md's saved-formats list: it is read
field by field with defaults, so nothing in it fails to open today, and a later change that cannot
be read that way adds a version and reads the shape before it.

## Word list

The [EFF large word list](https://www.eff.org/dice) (7776 words, lowercase), © Electronic Frontier
Foundation, [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/). It is checked in as
`src/lib/eff-large.ts`, one newline-joined string with the dice numbers removed, split into an array
at load. Its header is a `/*! … */` legal comment giving the source URL, the licence and the SHA-256
of the file it came from (`addd3553…903e`). Vite 8 strips legal comments when it minifies, so
`toolsApp` in `@tools/ui/vite` keeps them for every app (`build.rolldownOptions.output.comments.legal`),
which leaves the other apps' bundles unchanged since none of their code carries one. A `.ts` module rather than a `.txt` with `?raw`, so Bun's tests and
Vite both read it unchanged. The chunk is 62.5 KB raw and 25.1 KiB gzip.

It is loaded with `import("./lib/words.js")` the first time Passphrase is shown, so Password and
PIN never parse it. Vite emits it as its own chunk, which the site worker precaches with every
other file, so it works offline after one visit. While it loads, the results say "Loading word
list…"; if it fails, they say so with a Retry button, which moves focus to Generate as it hides.
Generate tries the load again too. The message is `role="status"`, as is "Choose at least one
character set".

## Help

What each mode and option does; how strength is worked out and the labels' assumption; that the
results are not kept anywhere and never leave the page, and that the clipboard is not cleared;
what the site's page-view beacon reports (the page's address and load timings, not its content);
that a typed password cannot be checked here (see Decisions). The word-list credit, as the licence
requires: "EFF large word list, dice numbers removed", CC BY 3.0 US, linking the list and the
licence.

## Modules (`apps/password/src`)

- `main.ts` — wiring: header, menu, Help, events, rendering.
- `prefs.ts` — `readPrefs` / `writePrefs` for `tools.password.prefs`, over `readStored` /
  `writeStored`; `parsePrefs` holds the field-by-field reading, for tests.
- `styles.css` — the app's styles, the range slider among them.
- `lib/random.ts` — `createSource(fill)`, the buffered reader; `randomBelow(n, source)` with the
  rejection rule.
- `lib/charsets.ts` — the four sets, look-alikes, `parseSymbols(text)` → set plus ignored chars,
  `chosenSets(options)`.
- `lib/password.ts` — `generatePassword(sets, length, eachSet, source)`,
  `countPasswords(sizes, length, eachSet)` (inclusion–exclusion, in `BigInt`), `passwordEntropy`,
  `generatePin`, `pinEntropy`.
- `lib/passphrase.ts` — `generatePassphrase(list, options, source)`, which returns the words as
  written (capitalised, one with its digit) for the caller to join and for Spell;
  `passphraseEntropy(words, number)`, which needs only the list's size, so the strength shows
  before the list has loaded.
- `lib/entropy.ts` — `log2Big`, rounding down to 0.1, `strengthLabel(shownBits)`.
- `lib/roll.ts` — the waits between the sets that flash by after Generate.
- `lib/spell.ts` — character names and word-by-word reading for Spell.
- `lib/words.ts` — splits `eff-large.ts` into the array; the lazy entry.

## Tests

- `random`: values at and above the rejection limit are skipped, fed by a fixed `fill`; the reader
  refills after 256 values.
- `password`: `passwordEntropy` against brute-force enumeration for small sets and lengths (sets of
  2, 2 and 1 characters, lengths 1–6), with and without the rule; known values (defaults 130.9,
  131.0 without the rule); a set on but empty after the look-alike filter (symbols `|` with Avoid
  look-alikes) is not chosen and does not enter `K`, the sum or the rule; with the rule on, a
  length below the number of chosen sets is clamped up to it and the count is never 0; with the
  rule on, a tiny case is uniform over its valid strings, by chi-square against a precomputed
  critical value; every generated password uses only chosen, non-look-alike characters and has
  the right length.
- `passphrase`: 7776 unique words, each `[a-z-]+`; entropy values (six words with a number shows
  83.4); Add a digit puts exactly one digit at the end of one word; separators and capitals as
  chosen; words run together always have their capitals and split back into the words drawn.
- `prefs`: missing, wrong-typed and out-of-range fields read as their defaults or clamped.
- `entropy`: `log2Big` matches `Math.log2` where both are exact, and for `2^1000`; `log2Big(0n)`
  throws; rounding down shows 120 as 120.0 and 131.09 as 131.0; labels at each threshold.
- `roll`: slow, fast, slow, and over within a second and a half.
- `spell`: characters and words named, every default symbol has a name.
- `catalog.test.ts` like the other apps.
- Browser (`tests/browser/password.spec.ts`, Chromium and WebKit): defaults and their strength,
  Generate's announcement, its roll (timing, stopped by Copy and by an option, no movement below,
  none with reduced motion), the length field's marking and clamping, the locked last set (its hint moves nothing) and an
  emptied symbol set, the symbol note and Reset, Passphrase (list loaded lazily, a digit, separators,
  None and its locked capitals, Spell), a word list that fails to load and Retry, PIN, Settings, Copy and a refused
  copy, the mode from the first paint, the header from 320px to 1280px with no sideways scroll,
  and axe (WCAG A/AA) in both themes in every mode, with Settings and Help open and on a phone.

There is no chi-square over real draws at `n` = 94 or 7776: modulo bias there is about 2^-25, far
too small to detect, so such a test would only test `getRandomValues`.

## Budget

Measured by the build's budget check: entry 9.2 KiB gzip (no dependencies beyond `@tools/ui`),
word chunk 25.1 KiB, total 34.3 KiB. `jsBudget` is `{ entryGzip: 10, totalGzip: 36 }`: the budget check
counts the word chunk in `totalGzip` only, since the page does not preload it.

## Out of scope

A password manager or vault; saving, syncing or exporting results; breach-list checks (they need
the network); checking a typed password's strength; other languages' word lists; custom word lists.

## Decisions

- **EFF large list**: designed for passphrases, 7776 well-known, typeable words, a licence that
  allows shipping with credit. The short lists give fewer bits a word for no gain on a keyboard.
- **Lazy word list**: it is three times the rest of the app; loading it only for Passphrase keeps
  the first paint of the default mode small, while the worker still makes it offline.
- **Exact entropy by inclusion–exclusion**, not a bound: whole-password rejection makes the
  distribution uniform over valid passwords, so the count is exact and cheap to compute.
- **One strength for all results**: entropy belongs to the options, not to a string; repeating it
  per row would suggest otherwise.
- **No typed-password check in the first release**: a character-class estimate calls `P@ssw0rd1`
  59 bits, which is wrong in the dangerous direction; an honest estimate needs a pattern and
  dictionary model like zxcvbn, hundreds of KiB and a runtime dependency that would need an ADR.
- **No clipboard auto-clear**: the browser cannot keep that promise, so none is made.
- **Symbols are editable, letters and digits are not**: sites that refuse some symbols are the
  common case; a full custom alphabet is in Later.
- **Words run together only with capitals**, and capitals counted as 0 bits: the number shown is
  never higher than the real one. Run together in lower case, `notable` could be `no` + `table`;
  with a capital starting each word it can be read one way only.
- **Lock hints beside the heading**: a hint shown under the switches moved everything below it;
  beside the card's heading it takes room that is already there.
- **"Add a digit", with samples**: "Add a number" did not say how much or where; one digit at the
  end of one word, shown as `horse7`, does.
- **Results first, one column**: the result is what is wanted; the options are a few switches.
- **No claim of zero network requests**: every page carries the site's analytics beacon, so the
  promise is narrower and true — results never leave the page, and the beacon sees no content.
- **Chosen sets are on and non-empty**: an emptied symbol set would otherwise enter the count and
  the rule, making the count of valid passwords 0; one definition serves the count, the rule and
  the locked last switch.
- **Rounding down on the final total**: rounding each part would understate twice, and an
  unrounded part could overstate; the epsilon keeps exact values whole. Per-word bits are written
  12.92 so no figure in the text is above the true one.
- **Weak means under 10 minutes on average**: an attacker finds the password halfway through the
  search on average; naming the hardware and hash keeps the assumption checkable.
- **One wiring call for theme and Help**: `bindToolHelp` already calls `bindThemeToggle`; a second
  call would bind the switch twice and each press would cancel itself.
- **A buffered reader for randomness**: one object hides the batching from the generators, and a
  fixed `fill` makes every generator testable without mocking `crypto`.
- **A message per result row**: a copy outcome belongs to the row copied, and the strength note
  keeps its one job.
- **`aria-disabled` on the last set**: a disabled button cannot be focused and its title is not
  read, so the reason would be hidden from keyboard and screen-reader users.
- **Look-alikes filtered when generating**: rewriting the symbol field would lose what was typed
  when the switch is turned off again; the note says what was left out.
- **Credit in a legal comment, kept site-wide**: a `/*! … */` comment kept through minification
  means the shipped chunk carries the licence notice as well as Help. The option lives in
  `toolsApp` rather than in a custom `vite.config.ts`, so every app's config stays the one line
  AGENTS.md asks for.
- **No descriptive title in the header**: Codec and Digests have one, but their headers hold no
  buttons at the start. Beside the modes it took the free room and pushed them to the far end,
  away from where every other app has its views.
- **Tests that can fail for the app's own faults**: a fixed-source rejection test and a small
  uniformity test catch real mistakes; chi-square at 94 or 7776 cannot see a bias of 2^-25.
- **`log2Big(0n)` throws**: log of zero has no value, and a silent `-Infinity` would show as a
  number; the chosen-set rule keeps the UI from asking.
- **Announcements once, not per step**: a screen reader reading every slider step is noise; one
  announcement when it settles, and a count on Generate, say what changed.
- **Slider styled in the app**: one control in one app does not earn shared CSS; theme tokens
  keep it in step with light and dark.
- **Both `user-select` spellings**: Safari still needs the prefixed one for one-click selection.
- **No autocomplete or spellcheck on options**: Firefox restores form values on reload, which
  would show options the prefs do not hold.
- **Prefs through `readStored` / `writeStored`**: the shared helpers never throw on blocked or
  full storage, and Time already uses them.
- **Saved format only once stable**: AGENTS.md's migration rule is for released apps; until then
  a format change fails closed.
- **Number fields generate only in range**: drawing on a half-typed value would flash results for
  a length nobody chose; clamping on `change` settles the field. The slider cannot hold a bad
  value, so it always generates.
- **Label from the shown number**: a label worked from the unrounded bits could disagree with the
  figure beside it at a threshold.
- **Colour re-renders, count redraws**: colour changes only how results look; a new count is a new
  set, and keeping some of the old ones would gain nothing.
- **Passphrase spelt word by word**: words are read well by a screen reader; spelling each letter
  would bury them.
- **Modes keep their own options**: a password length and a word count mean different things, so
  nothing is carried across, and switching mode draws fresh results.
- **3-word minimum kept**: some sites cap length; the label says Weak plainly rather than the app
  refusing.
- **No PIN pattern exclusion**: excluding `123456` or repeats lowers the entropy, and the chance of
  drawing one is negligible.
- **Word list as one string**: one newline-joined string parses faster and minifies smaller than
  an array literal of 7776 strings; it is split at load.
- **No `compactHome`**: dropping "Tools" alone would keep the name for a band of only about 38px
  (489–526px); one step is simpler and loses little.
- **Prefs have no version yet**: read field by field, a field that cannot be read takes its
  default and the rest are kept, so nothing fails to open. Released, the first change that cannot
  be read that way adds a version and reads the unversioned shape as the one before it.
- **Generators take the chosen sets**: the page works them out once for the count, the locks and
  the draw; the brute-force tests pass small sets of their own.
- **The passphrase generator returns its words**: EFF words such as `yo-yo` hold a hyphen, so
  splitting the joined text would be ambiguous for Spell.
- **Separators named in words**: a lone "-" or "." is hard to read on a small button, and the name
  is what a screen reader says.
- **Row buttons name their row**: five buttons all called "Copy" cannot be told apart by a screen
  reader.

## Later

- A custom alphabet mode (any characters, with the same exact entropy).
- Random capitalisation of a passphrase word, counted in bits.
- A typed-password estimate, if a small, honest model turns up and its size is measured.
- A per-app opt-out of the page-view beacon. A site-wide decision, outside this app.
