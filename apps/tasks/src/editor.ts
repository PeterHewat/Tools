/**
 * The task editor, opened in place in the task's row (one at a time; see "Editing a task" in
 * docs/apps/tasks.md). It is one element kept for as long as it is open: a redraw of the list
 * moves it into the new row rather than building it again, so what is being typed survives a
 * save or another tab's change. Only the parts drawn from the project (links, Move to top) are
 * redrawn.
 *
 * Its first line is the closed row's: the title field sits where the title was, with the same
 * font and no box of its own, and the close button takes the drag handle's place, so opening a
 * task moves neither its tick box nor its title (styles.css). The title field is a textarea kept
 * to one paragraph: it lays out and wraps its text as the closed row does, where an input places
 * it by its own rules (a pixel lower in Chromium). The rest opens below.
 */
import { debounce, iconSvg, type IconName } from "@tools/ui";
import { createAfterSearch } from "./after-search.js";
import { composing } from "./keyboard.js";
import { afterOptions, readyIds } from "./model.js";
import type { Project, Task } from "./types.js";

/** How long typing in the note pauses before it is saved. */
const NOTE_PAUSE = 600;

export interface EditorHooks {
  /** Saves the title (trimmed, never empty) and note; settles once saved or not. */
  save(taskId: string, title: string, note: string): Promise<unknown>;
  /** Close button and Escape. */
  close(): void;
  addNextStep(taskId: string): void;
  moveToTop(taskId: string): void;
  remove(taskId: string): void;
  link(taskId: string, afterId: string): void;
  unlink(taskId: string, afterId: string): void;
  /** "Add 'title'" in After…. */
  addBefore(taskId: string, title: string): void;
}

/** What the editor shows that comes from the project and the view. */
export interface EditorState {
  project: Project;
  /** The ready tasks listed in the view, in order: what Move to top counts. */
  listed: readonly string[];
}

export interface Editor {
  readonly taskId: string;
  readonly element: HTMLElement;
  /** Draws the links and Move to top from the project now; the fields keep what is typed. */
  update(state: EditorState): void;
  /** Saves what is typed and not saved yet. */
  flush(): void;
  /** A line under the actions ("comes after Buy paint"); null clears it. */
  say(message: string | null): void;
  focusTitle(): void;
  /** Runs a redraw that takes the editor out of the page and back, without saving on blur. */
  moving(run: () => void): void;
}

const button = (focus: string, className: string) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.dataset.focus = focus;
  return b;
};

/** An icon button named by its label, which its tooltip shows in full too. */
const iconButton = (icon: IconName, label: string, focus: string, className = "") => {
  const b = button(focus, `ui-btn ui-icon-btn tasks-editor-icon ${className}`.trim());
  b.setAttribute("aria-label", label);
  b.title = label;
  b.append(iconSvg(icon));
  return b;
};

/** Marked unusable without `disabled`, which would drop focus from a button just pressed. */
const setUsable = (b: HTMLButtonElement, usable: boolean) => {
  if (usable) b.removeAttribute("aria-disabled");
  else b.setAttribute("aria-disabled", "true");
};
const usable = (b: HTMLButtonElement) => b.getAttribute("aria-disabled") !== "true";

export function createEditor(task: Task, hooks: EditorHooks): Editor {
  const id = task.id;
  let stored = { title: task.title, note: task.note };
  let project: Project | null = null;
  let holding = false;
  /** Saves of the fields still under way: until they land, the project shows older text. */
  let saving = 0;

  const element = document.createElement("div");
  element.className = "tasks-editor";
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Edit task");

  // ---- Title and note ----

  const top = document.createElement("div");
  top.className = "tasks-editor-top";
  const title = document.createElement("textarea");
  title.className = "tasks-editor-title";
  title.rows = 1;
  title.value = task.title;
  title.autocomplete = "off";
  title.enterKeyHint = "done";
  title.dataset.focus = "edit-title";
  title.setAttribute("aria-label", "Title");
  const close = iconButton("close", "Close editor", "edit-close", "tasks-editor-close");
  close.addEventListener("click", () => hooks.close());
  top.append(title, close);

  const note = document.createElement("textarea");
  note.className = "tasks-editor-note";
  note.value = task.note;
  note.rows = 1;
  note.placeholder = "Note";
  note.dataset.focus = "edit-note";
  note.setAttribute("aria-label", "Note");

  function save() {
    const typed = title.value.trim();
    const t = typed || stored.title;
    if (t === stored.title && note.value === stored.note) return;
    stored = { title: t, note: note.value };
    saving++;
    void hooks.save(id, t, note.value).finally(() => saving--);
  }
  const saveNote = debounce(save, NOTE_PAUSE);

  /** One line, growing with what is typed (the note up to its max-height in styles.css). */
  function fit(field: HTMLTextAreaElement) {
    if (!field.isConnected) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }

  function commitTitle() {
    // A title is never empty: clearing it and leaving the field puts it back.
    if (!title.value.trim()) title.value = stored.title;
    saveNote.cancel();
    save();
  }
  title.addEventListener("blur", () => {
    if (!holding) commitTitle();
  });
  title.addEventListener("input", () => {
    // A title is one line: a line break pasted in becomes a space.
    if (/[\r\n]/.test(title.value)) {
      const oneLine = (s: string) => s.replace(/\r\n|[\r\n]/g, " ");
      const at = oneLine(title.value.slice(0, title.selectionStart)).length;
      title.value = oneLine(title.value);
      title.setSelectionRange(at, at);
    }
    fit(title);
  });
  title.addEventListener("keydown", (e) => {
    if (composing(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commitTitle();
    }
  });
  // A change of width rewraps both fields (a window resized, a phone turned).
  let width = 0;
  new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return;
    width = entry.contentRect.width;
    fit(title);
    fit(note);
  }).observe(element);
  note.addEventListener("input", () => {
    fit(note);
    saveNote();
  });
  note.addEventListener("blur", () => {
    if (!holding) saveNote.flush();
  });

  // ---- Links: "after Alpha ×, Bravo ×" ----

  const links = document.createElement("div");
  links.className = "tasks-editor-links";
  const linksHead = document.createElement("span");
  linksHead.className = "tasks-editor-head";
  linksHead.textContent = "after";
  linksHead.setAttribute("aria-hidden", "true");
  const linkList = document.createElement("ul");
  linkList.className = "tasks-editor-link-list";
  linkList.setAttribute("aria-label", "Comes after");
  links.append(linksHead, linkList);

  function drawLinks(current: Task, byId: Map<string, Task>) {
    const after = current.after.map((a) => byId.get(a)).filter((t): t is Task => !!t);
    links.hidden = !after.length;
    linkList.replaceChildren(
      ...after.map((a) => {
        const li = document.createElement("li");
        li.className = "tasks-editor-link";
        const name = document.createElement("span");
        name.className = "tasks-editor-link-name";
        name.textContent = a.title;
        if (a.doneAt !== null) name.dataset.done = "";
        const remove = button(`unlink:${a.id}`, "tasks-editor-unlink");
        remove.setAttribute("aria-label", `Remove: after ${a.title}`);
        remove.title = "Remove this link";
        remove.append(iconSvg("close"));
        remove.addEventListener("click", () => hooks.unlink(id, a.id));
        li.append(name, remove);
        return li;
      })
    );
  }

  // ---- After… ----

  const afterButton = iconButton("link", "After…", "edit-after");
  afterButton.setAttribute("aria-expanded", "false");
  const search = createAfterSearch({
    options: () => (project ? afterOptions(project, id) : []),
    pick: (afterId) => hooks.link(id, afterId),
    add: (t) => hooks.addBefore(id, t),
    closed() {
      afterButton.setAttribute("aria-expanded", "false");
      afterButton.focus();
    },
  });
  afterButton.addEventListener("click", () => {
    if (search.isOpen()) {
      search.close();
      afterButton.setAttribute("aria-expanded", "false");
    } else {
      search.open();
      afterButton.setAttribute("aria-expanded", "true");
    }
  });

  // ---- Actions ----

  const next = iconButton("next-step", "Add next step", "edit-next");
  next.addEventListener("click", () => hooks.addNextStep(id));
  // Only a ready task listed in the view moves; shown and usable from `update`.
  const toTop = iconButton("to-top", "Move to top", "edit-top");
  toTop.addEventListener("click", () => {
    if (usable(toTop)) hooks.moveToTop(id);
  });
  const remove = iconButton(
    "trash",
    "Delete task",
    "edit-delete",
    "tasks-danger tasks-editor-delete"
  );
  remove.addEventListener("click", () => hooks.remove(id));

  const actions = document.createElement("div");
  actions.className = "tasks-editor-actions";
  actions.append(next, afterButton, toTop, remove);

  const message = document.createElement("p");
  message.className = "tasks-editor-message";
  message.setAttribute("role", "status");

  element.append(top, note, links, actions, search.element, message);

  element.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented && !composing(e)) {
      e.preventDefault();
      hooks.close();
    }
  });

  return {
    taskId: id,
    element,
    update(state) {
      project = state.project;
      const byId = new Map(state.project.tasks.map((t) => [t.id, t]));
      const current = byId.get(id);
      if (!current) return;
      // What another tab saved shows, unless this one is typing or saving.
      if (!saving) {
        if (document.activeElement !== title && title.value.trim() === stored.title)
          title.value = current.title;
        if (document.activeElement !== note && !saveNote.pending && note.value === stored.note)
          note.value = current.note;
        stored = { title: current.title, note: current.note };
      }
      fit(title);
      fit(note);
      drawLinks(current, byId);
      const ready = new Set(readyIds(state.project));
      const at = state.listed.filter((t) => ready.has(t));
      const pos = at.indexOf(id);
      // Nothing to move past when it is the only ready task listed.
      toTop.hidden = pos < 0 || at.length < 2;
      setUsable(toTop, pos > 0);
      search.refresh();
    },
    flush() {
      if (!title.value.trim()) title.value = stored.title;
      saveNote.cancel();
      save();
    },
    say(text) {
      message.textContent = text ?? "";
    },
    focusTitle() {
      title.focus({ preventScroll: true });
      title.setSelectionRange(title.value.length, title.value.length);
    },
    moving(run) {
      holding = true;
      try {
        run();
      } finally {
        holding = false;
      }
    },
  };
}
