# ADR-003: CodeMirror 6 for code editing, behind one package

**Status:** Accepted

## Context

[ADR 001](001-static-apps-no-framework.md) keeps apps free of runtime dependencies, so that
the shipped files keep working for years whatever happens to the toolchain.

Several apps edit or show code: the JSON app's text and its converted views, the SVG app's live
source panel, JWT's decoded JSON, and planned apps such as Diff. What they need is an IDE's
editor: folding, bracket matching, auto-closing, indent on Enter, go to line, selection by
syntax, errors in place, large documents drawn only where they are on screen, plus the parts
that make an editor work for everyone: IME composition, phone keyboards and selection handles,
screen readers, right-to-left text.

A `<textarea>` with a coloured layer under it cannot hide lines, so it cannot fold. An editor
that draws its own text has to get all of the above right in every browser, and those are the
parts that take the longest to get right. CodeMirror 6 already does all of it.

## Decision

Code editing uses **CodeMirror 6**, bundled into each app's static files at pinned versions.

- It lives behind one package, **`@tools/editor`**. Apps import from that package, never from
  `@codemirror/*` or `@lezer/*` directly, so replacing it later changes one package.
- The package exposes what the apps need (text, selection, marks, folds, errors, languages,
  read-only, theme from the site's CSS custom properties), not CodeMirror's whole API.
- Only packages from the CodeMirror project (`@codemirror/*`, `@lezer/*` and their own small
  helpers) are allowed in. Each new one is added on purpose, in `@tools/editor`.
- A package only some apps need sits behind a subpath of `@tools/editor`, so the others never
  bundle it: `@codemirror/merge` is reached only as `@tools/editor/diff`, for Diff, and
  `@lezer/markdown` with `@codemirror/lang-markdown` (its list and quote commands and the CommonMark language data they
  look for, not its HTML, CSS or JavaScript languages) only as
  `@tools/editor/markdown`, for Notes.
- What a document means stays in the app: the JSON app's own parser decides what is valid and
  where the error is; the editor only shows it.

## Consequences

- The first runtime dependency in the repo. ADR 001's goal still holds: the output is static
  files that run from any server and need nothing at runtime that is not in them.
- Each app that edits code grows by about 120 KB gzipped (CodeMirror's view and state alone are
  about 65 KB). JSON loads its editor immediately, about 140 KB of JavaScript in total. SVG loads
  about 68 KB initially and a further 126 KB when its source panel is shown. Apps are built one
  by one, so each carries its own copy, and the site's service worker precaches every chunk,
  including lazy ones. That is paid once per deploy. Catalog budgets bound both initial and
  total JavaScript cost; splitting a bundle does not remove its offline download cost.
- Upgrades are deliberate: versions are pinned, and `bun run outdated` shows what moved.
- An app with a plain text field (a token, a key) keeps an `<input>` or `<textarea>`; the
  editor is for code.
