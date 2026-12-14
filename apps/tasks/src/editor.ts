/**
 * The task editor, opened in place in the task's row (one at a time; see "Editing a task" in
 * docs/apps/tasks.md). It is one element kept for as long as it is open: a redraw of the list
 * moves it into the new row rather than building it again, so what is being typed survives a
 * save or another tab's change. Only the parts drawn from the project (links, Move to top) are
 * redrawn.
 *
 * The title, the notes, the tags, what the task needs and what it unlocks are each a line of text
 * with a line under it. The title field takes the place of the row's title; it is a textarea kept
 * to one paragraph, so a pasted line break becomes a space. The rest opens below it. The row
 * (`list.ts`) has the chevron that closes the editor, and the app closes it on Escape.
 */
import { composing, debounce, iconSvg, type IconName } from "@tools/ui";
import { createChipField, type ChipOption } from "./chip-field.js";
import { linkOptions, offersAdd, readyIds } from "./model.js";
import { cleanTag, knownTags, sameTag, suggestTags, TAG_MAX, withTag, withoutTag } from "./tags.js";
import type { Project, Task } from "./types.js";

/** How long typing in the title or the note pauses before it is saved. */
const TYPING_PAUSE = 600;

export interface EditorHooks {
  /** Saves the title (trimmed, never empty) and note. Resolves false when they could not be. */
  save(taskId: string, typed: Typed, base: Typed): Promise<boolean>;
  addNextStep(taskId: string): void;
  moveToTop(taskId: string): void;
  remove(taskId: string): void;
  link(taskId: string, afterId: string): void;
  unlink(taskId: string, afterId: string): void;
  /** "Add 'title'" in Needs: a new task directly above, which this one then needs. */
  addBefore(taskId: string, title: string): void;
  /** "Add 'title'" in Unlocks: a new task below the ones this unlocks, which needs this one. */
  addAfter(taskId: string, title: string): void;
  /**
   * Replaces the task's tags. Settles once the save has been drawn, so the editor can tell an
   * older save from the list it has now.
   */
  setTags(taskId: string, tags: readonly string[]): Promise<unknown>;
}

/** A task's title and note. */
export interface Typed {
  title: string;
  note: string;
}

/** What the editor shows that comes from the project and the view. */
export interface EditorState {
  project: Project;
  /** The ready tasks listed in the view, in order: what Move to top counts. */
  listed: readonly string[];
}

export interface Editor {
  readonly taskId: string;
  /** The title as it is stored. */
  readonly title: string;
  readonly element: HTMLElement;
  /** Draws the links and Move to top from the project now; the fields keep what is typed. */
  update(state: EditorState): void;
  /** Saves what is typed and not saved yet. Resolves false when the title or note could not be. */
  flush(): Promise<boolean>;
  /** `flush`, and the step typed in Needs or Unlocks and not picked: the editor is closing. */
  finish(): Promise<boolean>;
  /** The title and note when they are not stored as typed, and what is stored; null otherwise. */
  unsaved(): { typed: Typed; base: Typed } | null;
  /** A line under the actions ("Needs Buy paint"); null clears it. */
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

/** "Add 'title'" among the tasks a link field offers. */
const ADD = "\u0000add";

/** Marked unusable without `disabled`, which would drop focus from a button just pressed. */
const setUsable = (b: HTMLButtonElement, usable: boolean) => {
  if (usable) b.removeAttribute("aria-disabled");
  else b.setAttribute("aria-disabled", "true");
};
const usable = (b: HTMLButtonElement) => b.getAttribute("aria-disabled") !== "true";

/** `typed`: what an earlier editor of this task could not save, shown in place of what is stored. */
export function createEditor(task: Task, hooks: EditorHooks, typed?: Typed): Editor {
  const id = task.id;
  /** What storage is known to hold. */
  let stored: Typed = { title: task.title, note: task.note };
  /** What was last given to `save`, which may be under way; `stored` again when it fails. */
  let sent = stored;
  let sending: Promise<boolean> = Promise.resolve(true);
  let project: Project | null = null;
  let holding = false;
  /** Saves of the fields still under way: until they land, the project shows older text. */
  let saving = 0;

  const element = document.createElement("div");
  element.className = "tasks-editor";
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Edit task");

  // ---- Title and note ----

  const title = document.createElement("textarea");
  title.className = "tasks-editor-title";
  title.rows = 1;
  title.value = typed?.title ?? task.title;
  title.autocomplete = "off";
  title.dir = "auto";
  title.enterKeyHint = "done";
  title.dataset.focus = "edit-title";
  title.setAttribute("aria-label", "Title");

  const note = document.createElement("textarea");
  note.className = "tasks-editor-note";
  note.value = typed?.note ?? task.note;
  note.rows = 1;
  note.dir = "auto";
  note.placeholder = "Notes";
  note.dataset.focus = "edit-note";
  note.setAttribute("aria-label", "Notes");

  /** The fields as they would be saved: a title is never empty. */
  const now = (): Typed => ({ title: title.value.trim() || stored.title, note: note.value });
  const same = (a: Typed, b: Typed) => a.title === b.title && a.note === b.note;

  function save(): Promise<boolean> {
    const mine = now();
    if (same(mine, sent)) return sending;
    sent = mine;
    saving++;
    sending = hooks.save(id, mine, stored).then((ok) => {
      saving--;
      if (ok) stored = mine;
      // Not stored: the next pause, or leaving the field, tries again.
      else if (sent === mine) sent = stored;
      return ok;
    });
    return sending;
  }
  // Not in the middle of a word being composed, which the redraw after a save would cut short.
  let composingText = false;
  const saveSoon = debounce(() => {
    if (composingText) saveSoon();
    else void save();
  }, TYPING_PAUSE);
  for (const field of [title, note]) {
    field.addEventListener("compositionstart", () => (composingText = true));
    field.addEventListener("compositionend", () => (composingText = false));
  }

  /** One line, growing with what is typed (the note up to its max-height in styles.css). */
  function fit(field: HTMLTextAreaElement) {
    if (!field.isConnected) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }

  function commitTitle() {
    // A title is never empty: clearing it and leaving the field puts it back.
    if (!title.value.trim()) title.value = stored.title;
    saveSoon.cancel();
    void save();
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
    saveSoon();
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
    saveSoon();
  });
  note.addEventListener("blur", () => {
    if (holding) return;
    saveSoon.cancel();
    void save();
  });

  // ---- Tags ----

  let taskTags = [...task.tags];
  /** Tag saves still in flight. A redraw from an earlier one must not put that older list back. */
  let tagWrites = 0;
  const tags = createChipField(
    "tasks-editor-tags",
    {
      head: "Tags",
      placeholder: "Add a tag",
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
      // Leaving the field keeps what was typed. A redraw takes the field out of the page and puts
      // it back, which is not leaving it: the word may be half typed.
      left: (query) => {
        if (!holding) addTag(query);
      },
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

  // ---- Links: what this task needs (the tasks it comes after), and what it unlocks ----

  function linkField(side: "needs" | "unlocks") {
    const after = side === "needs";
    const name = after ? "Needs" : "Unlocks";
    const link = (other: string) => (after ? hooks.link(id, other) : hooks.link(other, id));
    const add = (title: string) => (after ? hooks.addBefore(id, title) : hooks.addAfter(id, title));
    /**
     * Typed and left without Enter: a task's whole title links it, and a title like no other is
     * a new step. Part of some task's title may be a search given up, so it stays in the field.
     */
    const left = (query: string) => {
      const q = query.trim();
      if (!q || !project) return;
      const lower = q.toLowerCase();
      const alike = linkOptions(project, id, side).filter((o) =>
        o.task.title.toLowerCase().includes(lower)
      );
      const exact = alike.find((o) => o.task.title.trim().toLowerCase() === lower);
      if (exact ? exact.linked || exact.loop : alike.length) return;
      field.input.value = "";
      if (exact) link(exact.task.id);
      else add(q);
      field.refresh();
    };
    const field = createChipField(
      `tasks-editor-${side}`,
      {
        head: name,
        placeholder: "Add a step",
        field: name,
        chips: name,
        list: "Tasks",
        focus: `edit-${side}`,
        enterKeyHint: "done",
      },
      {
        options(query) {
          const all = project ? linkOptions(project, id, side) : [];
          const q = query.trim();
          const lower = q.toLowerCase();
          const list: ChipOption[] = all
            .filter((o) => !o.linked && (!lower || o.task.title.toLowerCase().includes(lower)))
            .map((o) => ({
              key: o.task.id,
              label: o.task.title,
              note: o.loop ? (after ? "needs this" : "this needs it") : o.task.doneAt ? "done" : "",
              disabled: o.loop,
            }));
          // A step not in the list yet: a new task, directly above this one or directly below.
          if (offersAdd(all, q)) list.push({ key: ADD, label: `Add “${q}”`, add: true });
          return list;
        },
        pick(option, query) {
          if (option.key === ADD) add(query.trim());
          else link(option.key);
        },
        remove: (other) => (after ? hooks.unlink(id, other) : hooks.unlink(other, id)),
        left: (query) => {
          if (!holding) left(query);
        },
      }
    );
    return { ...field, commit: () => left(field.input.value) };
  }
  const needsField = linkField("needs");
  const unlocksField = linkField("unlocks");

  // ---- Actions ----

  // Words, not an icon: a phone shows no tooltip to explain one.
  const next = button("edit-next", "ui-btn tasks-editor-next");
  // Each task typed in the bottom field then comes after the one before.
  next.textContent = "Add a chain of steps";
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
    "ui-btn--danger tasks-editor-delete"
  );
  remove.addEventListener("click", () => hooks.remove(id));

  const actions = document.createElement("div");
  actions.className = "tasks-editor-actions";
  actions.append(next, toTop, remove);

  const message = document.createElement("p");
  message.className = "tasks-editor-message";
  message.setAttribute("role", "status");

  element.append(
    title,
    note,
    tags.element,
    needsField.element,
    unlocksField.element,
    actions,
    message
  );

  function flush() {
    if (!title.value.trim()) title.value = stored.title;
    saveSoon.cancel();
    const saved = save();
    commitTag();
    return saved;
  }

  return {
    taskId: id,
    get title() {
      return stored.title;
    },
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
        if (document.activeElement !== note && note.value === stored.note)
          note.value = current.note;
        stored = { title: current.title, note: current.note };
        sent = stored;
      }
      fit(title);
      fit(note);
      // An older save can redraw before the list just shown has been written.
      if (tagWrites === 0) showTags(current.tags);
      else tags.refresh();
      const chip = (t: Task, remove: string) => ({
        key: t.id,
        label: t.title,
        done: t.doneAt !== null,
        remove,
      });
      needsField.setChips(
        current.after.flatMap((a) => {
          const t = byId.get(a);
          return t ? [chip(t, `Remove: needs ${t.title}`)] : [];
        })
      );
      unlocksField.setChips(
        state.project.tasks
          .filter((t) => t.after.includes(id))
          .map((t) => chip(t, `Remove: unlocks ${t.title}`))
      );
      const ready = new Set(readyIds(state.project));
      const at = state.listed.filter((t) => ready.has(t));
      const pos = at.indexOf(id);
      // Nothing to move past when it is the only ready task listed.
      toTop.hidden = pos < 0 || at.length < 2;
      setUsable(toTop, pos > 0);
    },
    flush,
    finish() {
      const saved = flush();
      needsField.commit();
      unlocksField.commit();
      return saved;
    },
    unsaved() {
      const mine = now();
      return same(mine, stored) ? null : { typed: mine, base: stored };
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
