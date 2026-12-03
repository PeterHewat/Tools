/**
 * The task editor, opened in place in the task's row (one at a time; see "Editing a task" in
 * docs/apps/tasks.md). It is one element kept for as long as it is open: a redraw of the list
 * moves it into the new row rather than building it again, so what is being typed survives a
 * save or another tab's change. Only the parts drawn from the project (links, Move to top) are
 * redrawn.
 *
 * The title, the note, the tags and what the task comes after are each a line of text with a
 * line under it. The close
 * button takes the drag handle's place. The title field is a textarea kept to one paragraph, so
 * a pasted line break becomes a space. The note and the tags open below the title.
 */
import { debounce, iconSvg, type IconName } from "@tools/ui";
import { createChipField, type ChipOption } from "./chip-field.js";
import { composing } from "./keyboard.js";
import { afterOptions, offersAdd, readyIds } from "./model.js";
import { cleanTag, knownTags, sameTag, suggestTags, TAG_MAX, withTag, withoutTag } from "./tags.js";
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
  /**
   * Replaces the task's tags. Settles once the save has been drawn, so the editor can tell an
   * older save from the list it has now.
   */
  setTags(taskId: string, tags: readonly string[]): Promise<unknown>;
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

/** "Add 'title'" among the tasks After… offers. */
const ADD = "\u0000add";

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

  // ---- Tags ----

  let taskTags = [...task.tags];
  /** Tag saves still in flight. A redraw from an earlier one must not put that older list back. */
  let tagWrites = 0;
  const tags = createChipField(
    "tasks-editor-tags",
    {
      field: "Add a tag",
      chips: "Tags",
      list: "Tags already used",
      focus: "edit-tag",
      enterKeyHint: "done",
    },
    {
      options(query) {
        const known = project ? knownTags(project.tasks) : taskTags;
        const suggestions = suggestTags(known, taskTags, query);
        const list: ChipOption[] = suggestions.map((tag) => ({ key: tag, label: tag }));
        const cleaned = cleanTag(query);
        if (
          cleaned &&
          !taskTags.some((t) => sameTag(t, cleaned)) &&
          !suggestions.some((t) => sameTag(t, cleaned))
        )
          list.push({ key: cleaned, label: `Add “${cleaned}”`, add: true });
        return list;
      },
      pick: (option) => addTag(option.key),
      remove: (tag) => replaceTags(withoutTag(taskTags, tag)),
      // Leaving the field keeps what was typed.
      left: (query) => addTag(query),
    }
  );
  tags.input.maxLength = TAG_MAX;

  function showTags(next: readonly string[]) {
    taskTags = [...next];
    tags.setChips(taskTags.map((t) => ({ key: t, label: t, remove: `Remove tag ${t}` })));
  }

  /** Shows `next` at once, then saves it. A second change builds on `next`, not the last save. */
  function replaceTags(next: readonly string[]) {
    showTags(next);
    tagWrites++;
    void Promise.resolve(hooks.setTags(id, taskTags)).finally(() => {
      tagWrites--;
      // The last save has been drawn: take its spelling, or put the chips back when it failed.
      if (tagWrites === 0 && project) {
        const saved = project.tasks.find((t) => t.id === id);
        if (saved) showTags(saved.tags);
      }
    });
  }

  function addTag(text: string) {
    const known = project ? knownTags(project.tasks) : [];
    const next = withTag(taskTags, known, text);
    tags.input.value = "";
    if (next) replaceTags(next);
    else tags.refresh();
  }

  function commitTag() {
    if (tags.input.value.trim()) addTag(tags.input.value);
  }

  // ---- After: the tasks this one comes after, as chips, and a search to add one ----

  const after = createChipField(
    "tasks-editor-after",
    {
      field: "After…",
      chips: "Comes after",
      list: "Tasks",
      focus: "edit-after",
      enterKeyHint: "done",
    },
    {
      options(query) {
        const all = project ? afterOptions(project, id) : [];
        const q = query.trim();
        const lower = q.toLowerCase();
        const list: ChipOption[] = all
          .filter((o) => !o.linked && (!lower || o.task.title.toLowerCase().includes(lower)))
          .map((o) => ({
            key: o.task.id,
            label: o.task.title,
            note: o.loop ? "comes after this" : o.task.doneAt ? "done" : "",
            disabled: o.loop,
          }));
        // A forgotten step: a new task directly above, which this one then comes after.
        if (offersAdd(all, q)) list.push({ key: ADD, label: `Add “${q}”`, add: true });
        return list;
      },
      pick(option, query) {
        if (option.key === ADD) hooks.addBefore(id, query.trim());
        else hooks.link(id, option.key);
      },
      remove: (afterId) => hooks.unlink(id, afterId),
    }
  );

  // ---- Actions ----

  // Words, not an icon: a phone shows no tooltip to explain one.
  const next = button("edit-next", "ui-btn tasks-editor-next");
  next.textContent = "Next step";
  next.setAttribute("aria-label", "Add next step");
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
  actions.append(next, toTop, remove);

  const message = document.createElement("p");
  message.className = "tasks-editor-message";
  message.setAttribute("role", "status");

  element.append(top, note, tags.element, after.element, actions, message);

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
      // An older save can redraw before the list just shown has been written.
      if (tagWrites === 0) showTags(current.tags);
      else tags.refresh();
      after.setChips(
        current.after.flatMap((a) => {
          const t = byId.get(a);
          return t
            ? [
                {
                  key: a,
                  label: t.title,
                  done: t.doneAt !== null,
                  remove: `Remove: after ${t.title}`,
                },
              ]
            : [];
        })
      );
      const ready = new Set(readyIds(state.project));
      const at = state.listed.filter((t) => ready.has(t));
      const pos = at.indexOf(id);
      // Nothing to move past when it is the only ready task listed.
      toTop.hidden = pos < 0 || at.length < 2;
      setUsable(toTop, pos > 0);
    },
    flush() {
      if (!title.value.trim()) title.value = stored.title;
      saveNote.cancel();
      save();
      commitTag();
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
