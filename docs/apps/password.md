# Password

Not built yet. Status and build order are on the [roadmap](../README.md).

Generate strong passwords, passphrases and PINs in the browser, with their strength shown plainly.

Catalog: slug `password`, name **Password**, no `title` (the name is not an abbreviation), blurb
as on the roadmap, `art: true`. Nothing is sent anywhere, and the page makes no network request
once loaded.

## Layout

The header holds, after "‹ Tools Password", the mode as a `.ui-seg` of three buttons —
**Password**, **Passphrase**, **PIN** — and in `.ui-header-end` the Settings cog (`.ui-menu`
with `bindMenu`), the theme switch (`bindThemeToggle`) and Help (`bindToolHelp("password")`,
a `.ui-dock`). The page is one column, at most about 720px wide, on every screen:

1. **Results** card (`.ui-card`): heading row (`.ui-row`) with "Results", the strength (bits and
   label, as `.ui-note`) and a **Generate** text button; a strength bar under it; then the list.
2. **Options** card for the current mode.

Results come first in the DOM and on screen, so a phone opens on something to copy and the
reading order matches what is seen. There is no reordering by CSS.

Phone header, in levels measured on the built page (not guessed): first "‹ Tools Password"
reduces to "‹" at the catalog's `compactHeader`; then the mode buttons become a
`.ui-view-picker` select, as in JSON and Time. Cog, theme switch and Help stay in the bar at
every width; nothing else needs a "⋯" menu.

## Modes

Changing any option, or the mode, generates new results at once. Out-of-range numbers are
clamped to the limits when the field is left; while a field cannot be read, it is marked and the
previous results stay.

**Password.** Length 4–128 (default 20), as a range slider beside a number field. Switches
(`.ui-switch`, `bindSwitch`): **Lowercase** `a–z`, **Uppercase** `A–Z`, **Digits** `0–9`,
**Symbols**, all on by default; **Avoid look-alikes**, off; **At least one of each**, on. The last
set still on cannot be switched off (its switch is disabled, with a title saying why). Symbols has
an editable field holding the symbol set, default all 32 ASCII punctuation characters
``!"#$%&'()*+,-./:;<=>?@[\]^_`{|}~``. It accepts printable ASCII other than letters, digits and
space; anything else is ignored and the note beside it says so ("é and space ignored"), and
duplicates count once. The note gives the count ("32 symbols"). Emptied, symbols contribute
nothing; if they were the only set on, the results say "Choose at least one character set".
Look-alikes are `0 O o 1 I l |`; with the switch on they are left out of every set, the symbol
field included.

**Passphrase.** Words 3–12 (default 6), drawn from the EFF large word list. Separator, a `.ui-seg`:
hyphen (default), space, period, underscore. **Capitalise** (off) writes each word with a capital
first letter. **Add a number** (off) appends one digit to one word, the word and the digit chosen
at random (`correct-horse7-battery`). There is no "no separator" choice: words run together can be
read more than one way, so the bits shown would be too high.

**PIN.** Digits only, length 4–12 (default 6). The options card says a PIN is only as strong as
the attempt limit of whatever checks it; the strength label calls it weak, which is true offline.

## Randomness

All randomness is `crypto.getRandomValues`. `randomBelow(n)` draws a `Uint32` `x` and rejects it
while `x >= 2^32 - (2^32 mod n)`, then returns `x mod n`; every value below `n` is equally likely.
Values are drawn in batches of 256 to keep calls few. No `Math.random` anywhere in the app.

A password is `length` independent uniform picks from the union of the chosen sets (they never
overlap). With **At least one of each** on, a password missing any chosen set is thrown away whole
and drawn again. That keeps every valid password equally likely, which is what makes the exact
count below the true entropy. Placing one character from each set and shuffling is not used: it
favours some passwords over others and its entropy is hard to state. The worst case allowed (length
4, all four sets, a single symbol) keeps about 1 draw in 100, so there is no attempt limit.

A passphrase is `words` independent uniform picks from the list (repeats allowed), then, with
**Add a number**, a uniform word position and a uniform digit. A PIN is `length` uniform digits.

## Strength

Strength is the entropy of the generator for the current options — what an attacker who knows the
options must search — not a guess from the text. It is the same for every result, so it is shown
once, in the Results heading: bits to one decimal, rounded down so it is never overstated, then a
label.

- **Password**, `n` = total characters across chosen sets, `L` = length: without "at least one of
  each", `L · log2(n)`. With it, the count of valid passwords by inclusion–exclusion over the chosen
  sets `K` with sizes `n_i`: `N = Σ_{S ⊆ K} (−1)^|S| · (n − Σ_{i∈S} n_i)^L`, and the entropy is
  `log2(N)`. At most 16 terms, computed in `BigInt` (`94^128` is about `2^839`); `log2` of a
  `BigInt` takes its bit length `b` and the top 53 bits: `(b − 53) + log2(Number(N >> (b − 53)))`.
  Defaults give about 130.9 bits (131.1 without the rule).
- **Passphrase**: `words · log2(7776)` (12.925 bits a word; 77.5 for six). Capitalise adds 0 bits —
  it is the same for every word. Add a number adds `log2(10 · words)` (5.9 for six words), since
  each position and digit gives a different string. A few EFF words contain a hyphen; the
  ambiguity that adds with the hyphen separator is far below the 0.1 shown and is ignored.
- **PIN**: `L · log2(10)`.

Labels, for an attacker making 10^12 guesses a second offline (a fast hash on good hardware):
**Weak** below 50 bits (under 20 minutes on average), **Fair** 50 to below 72, **Strong** 72 to
below 100 (about 75 years on average at 72), **Very strong** 100 and up. The bar fills to 128 bits
and is coloured `--danger`, `--warn`, `--ok`, `--ok`; the label is always written, so colour is
never the only cue. Help states the assumption.

## Results

Five results by default (Settings: 1, 5 or 10). Each row is a list item holding the result in a
`<code>` element (`--mono`, wraps anywhere, `user-select: all` so one click selects it whole),
a copy button (`copy` icon, `copyText`) and a **Spell** button. Results are never form fields, so
password managers do not offer to save them. Generate draws a fresh set; the page draws one on
every load.

With **Colour characters** on (Settings, default on), digits take `--accent` and symbols
`--violet`; letters stay `--text`. Colour is an aid, not the only cue: Spell writes the result out
below the row, one item per character ("capital A, b, seven, hash"), as text a screen reader reads
character by character. It is a toggle with `aria-expanded`, closed by default, and closes when
the results change. The results list is not a live region: generating does not read every
password aloud. The strength note is `role="status"`.

Copy writes the plain text with the Clipboard API. When the browser refuses, the result is
selected and the note says "Copy blocked: the text is selected". The app does not clear the
clipboard later: a page cannot clear it once closed or in the background, cannot tell whether the
clipboard still holds its text, and clipboard managers keep their own history. Help says so rather
than promising it.

## What is kept

`tools.password.prefs` in localStorage, read field by field with a default for anything missing or
of the wrong type, and clamped to the limits above:

| Field                              | Type                                      | Default    |
| ---------------------------------- | ----------------------------------------- | ---------- |
| `mode`                             | `"password"` \| `"passphrase"` \| `"pin"` | `password` |
| `length`                           | integer 4–128                             | 20         |
| `lower` `upper` `digits` `symbols` | boolean                                   | true       |
| `symbolSet`                        | string, filtered as in the field          | all 32     |
| `avoidLookAlikes`                  | boolean                                   | false      |
| `eachSet`                          | boolean                                   | true       |
| `words`                            | integer 3–12                              | 6          |
| `separator`                        | `"-"` \| `" "` \| `"."` \| `"_"`          | `-`        |
| `capitalise` `number`              | boolean                                   | false      |
| `pinLength`                        | integer 4–12                              | 6          |
| `count`                            | 1 \| 5 \| 10                              | 5          |
| `colour`                           | boolean                                   | true       |

If every set reads as off, the four set switches return to their defaults. The Help dock's open
state is kept per tab by `bindDock`. Nothing else is stored: results live only in the page's
memory. There is no draft (`writeDraft` is not used), nothing in the URL or history, nothing in
the title, and nothing in IndexedDB or the service worker's cache, which holds only the app's
files.

## Word list

The [EFF large word list](https://www.eff.org/dice) (7776 words, lowercase), © Electronic Frontier
Foundation, [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/). It is checked in as
`src/lib/eff-large.ts`, one newline-separated string with the dice numbers removed, and a header
comment giving the source URL, the licence and the SHA-256 of the file it came from. A `.ts`
module rather than a `.txt` with `?raw`, so Bun's tests and Vite both read it unchanged. About
62 KB raw and roughly 20–25 KiB gzip.

It is loaded with `import("./lib/words.js")` the first time Passphrase is shown, so Password and
PIN never parse it. Vite emits it as its own chunk, which the site worker precaches with every
other file, so it works offline after one visit. While it loads, the results say "Loading word
list…"; if it fails, they say so with a Retry button. Help credits the list with both links, as
the licence requires.

## Help

What each mode and option does; how strength is worked out and the labels' assumption; that the
results are not kept anywhere and that the clipboard is not cleared; that a typed password cannot
be checked here (see Decisions); the word-list credit.

## Modules (`apps/password/src`)

- `main.ts` — wiring: header, menu, Help, events, rendering.
- `prefs.ts` — `readPrefs` / `writePrefs` for `tools.password.prefs`.
- `lib/random.ts` — `randomBelow(n, source)` with the rejection rule; `source` fills a
  `Uint32Array`, `crypto.getRandomValues` by default, a fixed sequence in tests.
- `lib/charsets.ts` — the four sets, look-alikes, `parseSymbols(text)` → set plus ignored chars.
- `lib/password.ts` — `generatePassword`, `passwordEntropy` (inclusion–exclusion), `generatePin`,
  `pinEntropy`.
- `lib/passphrase.ts` — `generatePassphrase(words, options, source)`, `passphraseEntropy`.
- `lib/entropy.ts` — `log2Big`, `strengthLabel(bits)`, rounding down to 0.1.
- `lib/spell.ts` — character names for Spell.
- `lib/words.ts` — splits `eff-large.ts` into the array; the lazy entry.

## Tests

- `random`: values at and above the rejection limit are skipped (fed by a fixed source); a
  chi-square test over 200,000 real draws for `n` = 94 and `n` = 7776, failing only beyond
  p < 10^-6 so it does not flake.
- `password`: `passwordEntropy` against brute-force enumeration for small sets and lengths (sets of
  2, 2 and 1 characters, lengths 1–6), with and without the rule; known values (defaults, 130.9);
  length shorter than the number of sets gives no valid password and the UI prevents it; with the
  rule on, a tiny case sampled 100,000 times is uniform over its valid strings (chi-square); every
  generated password uses only chosen, non-look-alike characters and has the right length.
- `passphrase`: 7776 unique words, each `[a-z-]+`; entropy values; Add a number puts exactly one
  digit at the end of one word; separators and capitals as chosen.
- `prefs`: missing, wrong-typed and out-of-range fields read as their defaults or clamped.
- `entropy`: `log2Big` matches `Math.log2` where both are exact, and for `2^1000`; labels at each
  threshold.
- `catalog.test.ts` like the other apps.

## Budget

Estimated: entry about 8 KiB gzip (no dependencies beyond `@tools/ui`), word chunk about 25 KiB.
Set `jsBudget` to the measured sizes plus a small margin at the first build, roughly
`{ entryGzip: 10, totalGzip: 36 }`; `totalGzip` counts the word chunk.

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
- **No separator-less passphrases**, and capitals counted as 0 bits: the number shown is never
  higher than the real one.
- **Results first, one column**: the result is what is wanted; the options are a few switches.

## Later

- A custom alphabet mode (any characters, with the same exact entropy).
- Random capitalisation of a passphrase word, counted in bits.
- A hide-results switch for screens others can see.
- A typed-password estimate, if a small, honest model turns up and its size is measured.
