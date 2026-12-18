/**
 * The open note: its title field, the "⋯" note menu, the editor, the preview and the status line
 * (words, characters, the save state). It shows what it is given and reports what the person
 * does; saving, and what a menu item does, are the app's (`app.ts`).
 */
import { createEditor, type Editor, type EditorKey } from "@tools/editor";
import { bindFind, type Find } from "@tools/editor/find";
import { markdownLanguage } from "@tools/editor/markdown";
import { bindMenu, bindOneLine, byId, composing } from "@tools/ui";
import { countLine } from "./lib/page.js";
import { findAll, fold } from "./lib/search.js";
import type { View } from "./lib/types.js";
import { countCharacters, countWords } from "./lib/words.js";
import { createPreview, previewDelay, type Preview } from "./preview.js";

/** Over this many characters the status line says "Large note". */
const LARGE = 1_000_000;

export type SaveState =
  | { kind: "none" }
  | { kind: "saving" }
  | { kind: "saved" }
  /** The store refused the save: shown as an alert, with Retry and Download .md. */
  | { kind: "failed"; reason: string }
  /** Not saved for a reason the bar at the bottom explains (another tab). */
  | { kind: "refused" };

export interface NoteMenuActions {
  download(): void;
  copyMarkdown(): void;
  copyFormatted(): void;
  remove(): void;
  /** Pin to top, or Unpin when the note is pinned. */
  pin(): void;
}

export interface NotePaneOptions {
  /** The person typed in the title field. */
  onTitle(): void;
  /** The text changed, other than by `open`: typed, pasted, undone, or a task ticked. */
  onText(): void;
  /** A task box in the preview was ticked (`tickEdit` decides what that writes). */
  onTick(at: number, checked: boolean): void;
  onRetry(): void;
  /** Download .md: from the note menu and from a failed save's alert. */
  menu: NoteMenuActions;
  /** Show images from the web. */
  images(): boolean;
  /** Keys tried before the editor's own. */
  keys: readonly EditorKey[];
  /** Find opened over the preview alone: show the text, which find searches and edits. */
  showText(): void;
}

export interface NotePane {
  readonly editor: Editor;
  readonly preview: Preview;
  readonly title: HTMLTextAreaElement;
  /** Shows a note: the title, the text with the history started again, and its counts. */
  open(title: string, text: string): void;
  /**
   * Shows another tab's version of the open note, caret and scroll kept where the text did not
   * change, without taking it for an edit.
   */
  sync(title: string, text: string): void;
  /** A brief word in the status line ("Copied"); cleared after a few seconds. */
  say(message: string): void;
  /** Hides the note's parts when no note is open. */
  setOpen(open: boolean): void;
  /** Closes find and its marks; false when it was not open. */
  closeFind(): boolean;
  /** The note menu offers Unpin for a pinned note, Pin to top otherwise. */
  setPinned(pinned: boolean): void;
  setView(view: View): void;
  /** The editor's accessible name follows the title. */
  updateLabel(): void;
  setSave(state: SaveState): void;
  /** The tab's draft could not keep the unsaved text: "Not kept in this tab". */
  setDraftKept(kept: boolean): void;
  /** Re-renders the preview now, from the editor's text. `still`: without scrolling it. */
  renderNow(still?: boolean): void;
  /** Marks every match in the editor and selects the first; no words clears them. */
  markWords(words: readonly string[]): void;
  /** True when there were marks to clear. */
  clearMarks(): boolean;
  /** Focuses the note's text: the editor, or the preview when it is shown alone. */
  focusNote(): void;
}

export function createNotePane(options: NotePaneOptions): NotePane {
  const main = byId("app");
  const none = byId("note-none");
  const head = byId("note-head");
  const body = byId("note-body");
  const status = byId("status");
  const count = byId("status-count");
  const large = byId("status-large");
  const refresh = byId<HTMLButtonElement>("refresh-button");
  const saveState = byId("save-state");
  const saveError = byId("save-error");
  const saveErrorText = byId("save-error-text");
  const retry = byId<HTMLButtonElement>("retry-button");
  const saveDownload = byId<HTMLButtonElement>("save-download");
  const draftState = byId("draft-state");
  const note = byId("status-note");
  const title = bindOneLine(byId<HTMLTextAreaElement>("note-title"));

  let view: View = "split";
  /** Set while `open` replaces the text, so the change is not taken for an edit. */
  let opening = false;
  let marked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** How long the last render of this note took, in ms. */
  let lastRender = 0;
  let frame = 0;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  /** Counts the notes opened, so find searches a newly opened note afresh. */
  let opened = 0;
  let find: Find | undefined;

  const previewShown = () => view !== "edit";

  const preview = createPreview({
    onTick: (at, checked) => options.onTick(at, checked),
    onFragment: () => {},
  });
  // It scrolls on its own, so it takes focus from the keyboard to be scrolled by it.
  preview.element.tabIndex = 0;
  byId("preview").append(preview.element);

  const editor = createEditor(byId("editor"), {
    language: markdownLanguage,
    gutter: false,
    lineWrapping: true,
    lineDirection: true,
    closeBrackets: "`([",
    label: "Note",
    placeholder: "Write in Markdown",
    keys: options.keys,
    onChange: () => {
      find?.changed();
      if (opening) return;
      settleSoon();
      options.onText();
    },
    onScroll: () => {
      if (view !== "split" || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        preview.followOffset(editor.topOffset);
      });
    },
  });

  find = bindFind(
    [editor],
    () => ({ editor, text: editor.text, mode: `note ${opened}`, editable: true }),
    {
      // With no note open, Ctrl+F is the browser's.
      enabled: () => !head.hidden,
      onOpen: () => {
        if (view === "preview") options.showText();
      },
      // Find's marks went with it; the search's are not put back.
      onClose: () => {
        marked = false;
      },
    }
  );

  function renderNow(still = false) {
    clearTimeout(timer);
    const { scrollTop } = preview.element;
    const start = performance.now();
    preview.render(editor.text, { images: options.images() });
    lastRender = performance.now() - start;
    refresh.hidden = true;
    if (still) preview.element.scrollTop = scrollTop;
    else if (view === "split") preview.followOffset(editor.topOffset);
  }

  /** The counts and, when it is shown, the preview, brought up to the text. */
  function settle() {
    const text = editor.text;
    count.textContent = countLine(countWords(text), countCharacters(text));
    large.hidden = text.length <= LARGE;
    if (!previewShown() || preview.renderedText === text) {
      refresh.hidden = true;
      return;
    }
    if (previewDelay(text.length, lastRender) === null) refresh.hidden = false;
    else renderNow();
  }

  /** After the pause `previewDelay` asks for; over its limit only the counts, and Refresh. */
  function settleSoon() {
    clearTimeout(timer);
    const length = editor.text.length;
    timer = setTimeout(settle, previewDelay(length, lastRender) ?? 1000);
  }

  refresh.addEventListener("click", () => renderNow());

  title.addEventListener("input", () => {
    updateLabel();
    options.onTitle();
  });
  // Enter in the title goes on to the text, as a next line would.
  title.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || composing(e)) return;
    if (view !== "preview") editor.focus();
  });

  function updateLabel() {
    // CodeMirror sets the label once; the content element keeps one changed here.
    editor.dom
      .querySelector(".cm-content")
      ?.setAttribute("aria-label", title.value.trim() || "Note");
  }

  // ---- The note menu ----

  const noteMenu = byId("note-menu");
  const { close } = bindMenu(byId("note-menu-button"), noteMenu, { align: "end" });
  const item = (id: string, run: () => void) =>
    byId(id).addEventListener("click", () => {
      close();
      run();
    });
  item("download-item", () => options.menu.download());
  item("copy-item", () => options.menu.copyMarkdown());
  item("copy-formatted-item", () => options.menu.copyFormatted());
  item("delete-item", () => options.menu.remove());
  item("find-item", () => find!.show());
  item("pin-item", () => options.menu.pin());
  const pinLabel = byId("pin-label");
  // Copy formatted needs ClipboardItem; without it the item is not offered.
  byId("copy-formatted-item").hidden = typeof ClipboardItem === "undefined";

  retry.addEventListener("click", () => options.onRetry());
  saveDownload.addEventListener("click", () => options.menu.download());

  function setSave(state: SaveState) {
    const failed = state.kind === "failed";
    saveState.textContent =
      state.kind === "saving"
        ? "Saving…"
        : state.kind === "saved"
          ? "Saved"
          : state.kind === "refused"
            ? "Not saved"
            : "";
    saveErrorText.textContent = failed ? `Not saved — ${state.reason}` : "";
    saveError.classList.toggle("notes-failed", failed);
    retry.hidden = !failed;
    saveDownload.hidden = !failed;
  }

  return {
    editor,
    preview,
    title,
    open(t, text) {
      title.value = t;
      opening = true;
      try {
        editor.setText(text, "new");
      } finally {
        opening = false;
      }
      editor.setMarks([]);
      marked = false;
      opened++;
      find!.viewChanged();
      updateLabel();
      // Another note's render time says nothing about this one's.
      lastRender = 0;
      // Too long to render as it opens: the last note's preview must not stay in its place.
      if (previewDelay(text.length) === null)
        preview.placeholder("A note this long is previewed when you press Refresh.");
      preview.element.scrollTop = 0;
      settle();
    },
    sync(t, text) {
      if (title.value !== t) {
        title.value = t;
        updateLabel();
      }
      if (editor.text !== text) {
        opening = true;
        try {
          editor.setText(text, "sync");
        } finally {
          opening = false;
        }
        settleSoon();
        find!.refresh();
      }
    },
    say(message) {
      clearTimeout(noteTimer);
      note.textContent = message;
      noteTimer = setTimeout(() => (note.textContent = ""), 4000);
    },
    setOpen(open) {
      if (!open) find!.close();
      none.hidden = open;
      head.hidden = !open;
      body.hidden = !open;
      status.hidden = !open;
    },
    setView(next) {
      view = next;
      main.dataset.view = next;
      settle();
    },
    updateLabel,
    setSave,
    setDraftKept(kept) {
      draftState.hidden = kept;
    },
    renderNow,
    markWords(words) {
      const ranges = words.length ? findAll(fold(editor.text), words) : [];
      editor.setMarks(ranges.map((r, i) => ({ start: r.from, end: r.to, current: i === 0 })));
      marked = ranges.length > 0;
      const first = ranges[0];
      if (first) editor.select(first.from, first.to, { scroll: "center" });
    },
    setPinned(pinned) {
      pinLabel.textContent = pinned ? "Unpin" : "Pin to top";
    },
    closeFind() {
      if (!find!.open) return false;
      find!.close();
      return true;
    },
    clearMarks() {
      // While find is open the marks are its own.
      if (!marked || find!.open) return false;
      editor.setMarks([]);
      marked = false;
      return true;
    },
    focusNote() {
      if (view === "preview") preview.element.focus();
      else editor.focus();
    },
  };
}
