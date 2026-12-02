/**
 * The quick-add field at the bottom of a project: Enter adds the task and keeps the keyboard
 * open, and an "after …" tag makes the task added come after that one. What the tag points at
 * and what adding does are the app's; this keeps the field and the tag's chip.
 */
import { byId } from "@tools/ui";
import { composing } from "./keyboard.js";

export interface QuickAddActions {
  /** Adds a task titled `title` (trimmed, never empty). Resolves true once it is saved. */
  add(title: string): Promise<boolean>;
  /** The tag's remove button. */
  removeTag(): void;
  /** The field lost focus. */
  blurred(): void;
}

export interface QuickAdd {
  /** Shows the tag "after <title>", or none. */
  showTag(title: string | null): void;
  focused(): boolean;
  setHidden(hidden: boolean): void;
}

export function bindQuickAdd(actions: QuickAddActions): QuickAdd {
  const form = byId<HTMLFormElement>("add-form");
  const input = byId<HTMLInputElement>("add-input");
  const tag = byId("tag");
  const tagText = byId("tag-text");
  const remove = byId("tag-remove");

  // Pressing these must not take focus from the field, or the keyboard closes on a phone.
  for (const button of [remove, byId("add-submit")])
    button.addEventListener("pointerdown", (e) => {
      if (document.activeElement === input) e.preventDefault();
    });

  // Cleared at once, so the next step can be typed while this one saves (saves run in turn).
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    input.value = "";
    void actions.add(title).then((ok) => {
      // Not saved: give the text back, unless something else has been typed since.
      if (!ok && !input.value) input.value = title;
    });
  });
  remove.addEventListener("click", () => {
    actions.removeTag();
    input.focus();
  });
  input.addEventListener("blur", () => actions.blurred());
  // Backspace in an empty field removes the tag, as in a field of chips.
  input.addEventListener("keydown", (e) => {
    if (composing(e)) return;
    if (e.key === "Backspace" && !input.value && !tag.hidden) {
      e.preventDefault();
      actions.removeTag();
    }
  });

  return {
    showTag(title) {
      tag.hidden = title === null;
      tagText.textContent = title === null ? "" : `after ${title}`;
      remove.setAttribute(
        "aria-label",
        title === null ? "Remove tag" : `Stop adding after ${title}`
      );
      input.placeholder = title === null ? "Add a task" : "Add the next step";
    },
    focused: () => document.activeElement === input,
    setHidden(hidden) {
      form.hidden = hidden;
    },
  };
}
