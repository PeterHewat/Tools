/**
 * The find bar: find in the text on screen, step through the matches, and replace them where the
 * text can be edited. Used by JSON and Notes; the page holds the bar's markup (ids below) and
 * links `@tools/editor/find.css`.
 *
 * Markup: `#findbar` holding `#find-input`, `#find-count`, `#find-case`, `#find-prev`,
 * `#find-next` and `#find-close`, and optionally `#replace-row` with `#replace-input`,
 * `#replace-one` and `#replace-all`; `#find-open`, a button that opens and closes it, is
 * optional too. Ctrl+F opens it, rather than the browser's find, which cannot see the lines of a
 * long text that are not drawn; F3 steps through matches.
 */
import { byId, debounce, isPressed, setPressed } from "@tools/ui";
import type { Editor } from "./editor.js";

/** Counting stops here, so a one-letter search in a large text answers at once. */
export const MAX_MATCHES = 10_000;

export interface MatchOptions {
  matchCase?: boolean;
}

/**
 * Lowercase, each letter keeping its place: a few, such as İ, grow as they are lowered, which would
 * put every match after them one further along. Those stay as they are.
 */
function lower(text: string): string {
  const all = text.toLowerCase();
  if (all.length === text.length) return all;
  return text
    .replace(/\P{ASCII}/gu, (c) => {
      const low = c.toLowerCase();
      return low.length === c.length ? low : c;
    })
    .replace(/[A-Z]+/g, (s) => s.toLowerCase());
}

/** Offsets where `query` starts in `text`, in order, without overlaps; at most `limit`. */
export function findInText(
  text: string,
  query: string,
  { matchCase = false }: MatchOptions = {},
  limit = MAX_MATCHES
): number[] {
  if (!query) return [];
  const hay = matchCase ? text : lower(text);
  const needle = matchCase ? query : lower(query);
  const found: number[] = [];
  for (let i = hay.indexOf(needle); i >= 0 && found.length < limit;) {
    found.push(i);
    i = hay.indexOf(needle, i + needle.length);
  }
  return found;
}

/** Every match replaced, however many there are, and how many that was. */
export function replaceInText(
  text: string,
  query: string,
  replacement: string,
  options: MatchOptions = {}
): { text: string; count: number } {
  const at = findInText(text, query, options, Infinity);
  if (!at.length) return { text, count: 0 };
  const parts: string[] = [];
  let from = 0;
  for (const start of at) {
    parts.push(text.slice(from, start), replacement);
    from = start + query.length;
  }
  parts.push(text.slice(from));
  return { text: parts.join(""), count: at.length };
}

type FindEditor = Pick<Editor, "selection" | "select" | "setMarks" | "focus" | "setText">;

/** What find searches: the view on screen. */
export interface FindView {
  editor: FindEditor;
  /** Its text, as the view holds it. */
  text: string;
  /** Which view it is: a change of view starts the search again. */
  mode: string;
  /** Replace is offered only where the text can be edited. */
  editable?: boolean;
}

export interface FindHooks {
  /** Whether Ctrl+F and F3 open find now; while false they are the browser's. */
  enabled?(): boolean;
  /** Find is opening: the app can show the text first. */
  onOpen?(): void;
  /** Find closed, its marks taken away: the app can put back marks of its own. */
  onClose?(): void;
}

export interface Find {
  /** The text changed: the matches are found again when next needed. */
  changed(): void;
  /** Finds again now if the bar is open. */
  refresh(): void;
  /** Draws the marks again, on the view on screen only. */
  marks(): void;
  /** Another view is on screen. */
  viewChanged(): void;
  readonly open: boolean;
  /** Opens the bar, as Ctrl+F does: for a menu item that offers it. */
  show(): void;
  close(): void;
}

export function bindFind(
  editors: readonly FindEditor[],
  current: () => FindView,
  hooks: FindHooks = {}
): Find {
  const findOpenBtn = document.getElementById("find-open");
  const findBar = byId("findbar");
  const findInput = byId<HTMLInputElement>("find-input");
  const findCount = byId("find-count");
  const findCase = byId<HTMLButtonElement>("find-case");
  const findPrev = byId<HTMLButtonElement>("find-prev");
  const findNext = byId<HTMLButtonElement>("find-next");
  const replaceRow = document.getElementById("replace-row");
  const replaceInput = document.getElementById("replace-input") as HTMLInputElement | null;
  const replaceOne = document.getElementById("replace-one") as HTMLButtonElement | null;
  const replaceAll = document.getElementById("replace-all") as HTMLButtonElement | null;

  /** Bumped whenever the text changes, so find results know when they are out of date. */
  let findVersion = 0;
  let findKey = "";
  let textMatches: number[] = [];
  let findIndex = -1;
  /** What the last Replace all did, said in place of the count until the search changes. */
  let replaced = "";

  const findOpen = () => !findBar.classList.contains("hidden");
  const matchCase = () => ({ matchCase: isPressed(findCase) });
  const canReplace = () => !!replaceRow && current().editable === true;

  /** Searches again when the query, the options, the view or the text changed. */
  function refreshFind(): void {
    const query = findInput.value;
    const key = [query, isPressed(findCase), current().mode, findVersion].join("\u0000");
    if (key === findKey) return;
    findKey = key;
    textMatches = findInText(current().text, query, matchCase());
    findIndex = Math.min(findIndex, textMatches.length - 1);
    showFindCount();
    showMarks();
  }

  function showFindCount(): void {
    const n = textMatches.length;
    const capped = n >= MAX_MATCHES ? "+" : "";
    findCount.textContent = replaced
      ? replaced
      : !findInput.value
        ? ""
        : !n
          ? "No matches"
          : findIndex < 0
            ? `${n.toLocaleString()}${capped} matches`
            : `${(findIndex + 1).toLocaleString()} of ${n.toLocaleString()}${capped}`;
    findBar.classList.toggle("no-match", !!findInput.value && !n && !replaced);
    // Nothing to step to: the arrows say so rather than doing nothing.
    findPrev.disabled = findNext.disabled = !n;
  }

  /** Marks the matches in the view shown; the current one stands out. */
  function showMarks(): void {
    const size = findInput.value.length;
    const marks = findOpen()
      ? textMatches.map((m, k) => ({ start: m, end: m + size, current: k === findIndex }))
      : [];
    for (const editor of editors) editor.setMarks(editor === current().editor ? marks : []);
  }

  /** Moves to the next (1) or previous (-1) match; 0 picks the first at or after the caret. */
  function findStep(delta: number, focusText = current().mode !== "json"): void {
    refreshFind();
    const n = textMatches.length;
    if (!n) {
      findIndex = -1;
      showFindCount();
      return;
    }
    if (findIndex < 0 || delta === 0) {
      const caret = current().editor.selection.from;
      const after = textMatches.findIndex((m) => m >= caret);
      findIndex = after < 0 ? 0 : after;
      if (delta < 0) findIndex = (findIndex - 1 + n) % n;
    } else {
      findIndex = (findIndex + delta + n) % n;
    }
    const start = textMatches[findIndex];
    current().editor.select(start, start + findInput.value.length, { focus: focusText });
    showFindCount();
    showMarks();
  }

  /** The search changed: what Replace all said no longer applies. */
  function searchChanged(): void {
    replaced = "";
  }

  /**
   * Replaces the current match and moves to the next. With none chosen yet, or the caret moved
   * off it, the first press only chooses one, so nothing is replaced unseen.
   */
  function replaceCurrent(): void {
    if (!canReplace()) return;
    searchChanged();
    refreshFind();
    const { editor, text } = current();
    const start = textMatches[findIndex];
    const end = start === undefined ? -1 : start + findInput.value.length;
    const { from, to } = editor.selection;
    if (start === undefined || from !== start || to !== end) {
      findStep(0, false);
      return;
    }
    const replacement = replaceInput!.value;
    // One step of undo.
    editor.setText(text.slice(0, start) + replacement + text.slice(end), "edit");
    findVersion++;
    editor.select(start + replacement.length, undefined, { scroll: false });
    findIndex = -1;
    findStep(0, false);
  }

  /** Replaces every match, as one step of undo, and says how many. */
  function replaceEvery(): void {
    if (!canReplace() || !findInput.value) return;
    const { editor, text } = current();
    const result = replaceInText(text, findInput.value, replaceInput!.value, matchCase());
    if (result.count) {
      editor.setText(result.text, "edit");
      findVersion++;
    }
    findIndex = -1;
    refreshFind();
    replaced = `Replaced ${result.count.toLocaleString()}`;
    showFindCount();
  }

  /** The search button: opens find, or closes it when it is already open. */
  function toggleFind(): void {
    if (findOpen()) closeFind();
    else openFind();
  }

  function openFind(): void {
    hooks.onOpen?.();
    findBar.classList.remove("hidden");
    findOpenBtn?.setAttribute("aria-expanded", "true");
    if (replaceRow) replaceRow.hidden = !canReplace();
    const { from, to } = current().editor.selection;
    const selected = to - from < 200 ? current().text.slice(from, to) : "";
    if (selected && !selected.includes("\n")) findInput.value = selected;
    findInput.focus();
    findInput.select();
    findKey = "";
    searchChanged();
    refreshFind();
  }

  function closeFind(): void {
    if (!findOpen()) return;
    findBar.classList.add("hidden");
    findOpenBtn?.setAttribute("aria-expanded", "false");
    findSoon.cancel();
    for (const editor of editors) editor.setMarks([]);
    hooks.onClose?.();
    current().editor.focus();
  }

  const findSoon = debounce(() => findStep(0), 120);
  findInput.addEventListener("input", () => {
    searchChanged();
    findSoon();
  });
  findInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      findSoon.cancel();
      findStep(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeFind();
    }
  });
  findCase.addEventListener("click", () => {
    setPressed(findCase, !isPressed(findCase));
    searchChanged();
    findStep(0);
  });
  findPrev.addEventListener("click", () => findStep(-1));
  findNext.addEventListener("click", () => findStep(1));
  byId("find-close").addEventListener("click", closeFind);
  findOpenBtn?.addEventListener("click", toggleFind);
  replaceOne?.addEventListener("click", replaceCurrent);
  replaceAll?.addEventListener("click", replaceEvery);
  replaceInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) replaceEvery();
      else replaceCurrent();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeFind();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (hooks.enabled && !hooks.enabled()) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      openFind();
    } else if (e.key === "F3") {
      e.preventDefault();
      if (!findOpen()) openFind();
      else findStep(e.shiftKey ? -1 : 1);
    }
  });

  return {
    changed(): void {
      findVersion++;
    },
    refresh(): void {
      if (findOpen()) refreshFind();
    },
    marks: showMarks,
    viewChanged(): void {
      findIndex = -1;
      findKey = "";
      if (replaceRow) replaceRow.hidden = !canReplace();
      if (findOpen()) refreshFind();
      else showMarks();
    },
    get open() {
      return findOpen();
    },
    show: openFind,
    close: closeFind,
  };
}
