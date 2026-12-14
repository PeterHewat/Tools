/**
 * A line of chips with a field after them, and a list under it that opens on focus and narrows
 * as you type, marking the part that matches: the editor's tags, what the task needs and what
 * it unlocks. A muted word starts the line ("Tags", "Needs", "Unlocks"), so it says what the chips
 * are, as the closed row does: "needs Insulate walls, Fit window".
 *
 * A combobox over a listbox: the arrow keys move through the options that can be picked, Enter
 * picks, Backspace in the empty field removes the last chip, and Escape clears what was typed,
 * then hides the list. The chips and the text wrap onto more lines when they do not fit, so every
 * chip stays in sight; one too long for a whole line is cut short with an ellipsis.
 */
import { composing, iconSvg, oneLineField } from "@tools/ui";

export interface ChipOption {
  key: string;
  label: string;
  /** Said after the label, such as "done". */
  note?: string;
  disabled?: boolean;
  /** "Add '…'": shown as typed, not marked. */
  add?: boolean;
}

export interface Chip {
  key: string;
  label: string;
  done?: boolean;
  /** Its remove button's name. */
  remove: string;
}

export interface ChipFieldHooks {
  /** The options for what is typed now. */
  options(query: string): ChipOption[];
  pick(option: ChipOption, query: string): void;
  remove(key: string): void;
  /** Focus left the field with text typed, not to an option or another window. */
  left?(query: string): void;
}

export interface ChipFieldText {
  /** The word the line starts with. */
  head: string;
  /** What the empty field shows. */
  placeholder: string;
  /** The field's name. */
  field: string;
  chips: string;
  list: string;
  /** Its `data-focus`, which keeps focus on it across a redraw. */
  focus: string;
  enterKeyHint: string;
}

export interface ChipField {
  element: HTMLElement;
  input: HTMLTextAreaElement;
  setChips(chips: readonly Chip[]): void;
  /** Lists the options again, keeping what is typed. */
  refresh(): void;
}

let fields = 0;

/** The parts of `label` that match `query`, marked. */
function highlighted(label: string, query: string): Node {
  const q = query.trim();
  if (!q) return document.createTextNode(label);
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig");
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const match of label.matchAll(re)) {
    const at = match.index;
    const text = match[0];
    if (at === undefined || !text) continue;
    if (at > last) frag.append(label.slice(last, at));
    const mark = document.createElement("mark");
    mark.className = "tasks-tag-match";
    mark.textContent = text;
    frag.append(mark);
    last = at + text.length;
  }
  if (last === 0) return document.createTextNode(label);
  if (last < label.length) frag.append(label.slice(last));
  return frag;
}

export function createChipField(
  className: string,
  text: ChipFieldText,
  hooks: ChipFieldHooks
): ChipField {
  const prefix = `chips-${++fields}`;
  const element = document.createElement("div");
  element.className = `tasks-chip-box ${className}`;
  const field = document.createElement("div");
  field.className = "tasks-tag-field";
  field.tabIndex = -1;
  field.dataset.focus = `${text.focus}-line`;
  const chipList = document.createElement("ul");
  chipList.className = "tasks-tag-chips";
  chipList.setAttribute("aria-label", text.chips);
  const head = document.createElement("span");
  head.className = "tasks-chip-head";
  head.textContent = text.head;
  head.setAttribute("aria-hidden", "true");
  const input = oneLineField("tasks-tag-input");
  input.placeholder = text.placeholder;
  input.enterKeyHint = text.enterKeyHint;
  input.dataset.focus = text.focus;
  input.dir = "auto";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-label", text.field);
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", `${prefix}-list`);
  const list = document.createElement("ul");
  list.className = "tasks-search-list tasks-tag-suggest";
  list.id = `${prefix}-list`;
  list.hidden = true;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", text.list);
  // The chips and the text, beside the word: they wrap under one another, not under the word.
  const body = document.createElement("div");
  body.className = "tasks-chip-body";
  body.append(chipList, input);
  field.append(head, body);
  element.append(field, list);

  let chips: readonly Chip[] = [];
  let options: ChipOption[] = [];
  /** The option Enter picks, by index; -1 when none can be picked. */
  let active = 0;
  /** Escape hid the list; the next focus or keystroke shows it again. */
  let held = false;
  /** The chip whose button was pressed, and its place: focus goes to the one that takes it. */
  let removed: { key: string; at: number } | null = null;
  /** The press landed on an option, which picks itself. */
  let picking = false;

  const usable = (i: number) => !!options[i] && !options[i].disabled;

  function draw(reveal = false) {
    options = hooks.options(input.value);
    if (!usable(active)) active = options.findIndex((o) => !o.disabled);
    const open = !held && document.activeElement === input && options.length > 0;
    list.replaceChildren(
      ...options.map((option, i) => {
        const li = document.createElement("li");
        li.className = "tasks-search-option";
        li.id = `${prefix}-opt-${i}`;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(i === active));
        if (option.disabled) li.setAttribute("aria-disabled", "true");
        if (option.add) li.dataset.add = "";
        const label = document.createElement("span");
        label.className = "tasks-search-label";
        label.append(option.add ? option.label : highlighted(option.label, input.value));
        li.append(label);
        if (option.note) {
          const note = document.createElement("span");
          note.className = "tasks-search-note";
          note.textContent = option.note;
          li.append(note);
        }
        // Keeps focus, and the phone's keyboard, in the field.
        li.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          picking = true;
          // A press that slides off never clicks, so what was typed must still be kept on blur.
          const end = (ev: Event) => {
            document.removeEventListener("pointerup", end);
            document.removeEventListener("pointercancel", end);
            const onOption =
              ev.type === "pointerup" && ev.target instanceof Node && li.contains(ev.target);
            if (!onOption) picking = false;
          };
          document.addEventListener("pointerup", end);
          document.addEventListener("pointercancel", end);
        });
        li.addEventListener("click", () => {
          picking = false;
          if (!option.disabled) choose(option);
        });
        return li;
      })
    );
    list.hidden = !open;
    input.setAttribute("aria-expanded", String(open));
    if (open && active >= 0) {
      input.setAttribute("aria-activedescendant", `${prefix}-opt-${active}`);
      if (reveal) list.children[active]?.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  function choose(option: ChipOption) {
    const query = input.value;
    input.value = "";
    active = 0;
    hooks.pick(option, query);
    draw();
  }

  function step(by: number) {
    let i = active;
    do i += by;
    while (i >= 0 && i < options.length && !usable(i));
    if (usable(i)) active = i;
    draw(true);
  }

  input.addEventListener("focus", () => {
    held = false;
    active = 0;
    draw();
  });
  input.addEventListener("blur", () => {
    const fromList = picking;
    picking = false;
    // Another window or app took focus: the field still has it here, with what is half typed.
    const away = document.activeElement === input;
    if (!fromList && !away && input.value.trim()) hooks.left?.(input.value);
    draw();
  });
  input.addEventListener("input", () => {
    held = false;
    active = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (composing(e)) return;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && options.length) {
      e.preventDefault();
      step(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      // Escape leaves the options filled but hidden. Enter picks one only while they are shown.
      if (!list.hidden && usable(active)) choose(options[active]);
    } else if (e.key === "Backspace" && !input.value && chips.length) {
      e.preventDefault();
      hooks.remove(chips[chips.length - 1].key);
    } else if (e.key === "Escape" && (input.value || !list.hidden)) {
      e.preventDefault();
      e.stopPropagation();
      // Clear what was typed first, so the full list shows; Escape again hides it.
      const typed = input.value !== "";
      input.value = "";
      active = 0;
      held = !typed;
      draw();
    }
  });

  return {
    element,
    input,
    setChips(next) {
      chips = next;
      const held = chipList.contains(document.activeElement)
        ? (document.activeElement as HTMLElement).dataset.focus
        : undefined;
      chipList.hidden = chips.length === 0;
      chipList.replaceChildren(
        ...chips.map((chip, at) => {
          const li = document.createElement("li");
          li.className = "tasks-tag-chip";
          const name = document.createElement("span");
          name.className = "tasks-editor-link-name";
          name.textContent = chip.label;
          name.dir = "auto";
          if (chip.done) name.dataset.done = "";
          const remove = document.createElement("button");
          remove.type = "button";
          remove.className = "tasks-tag-remove";
          remove.dataset.focus = `${text.focus}:${chip.key}`;
          remove.setAttribute("aria-label", chip.remove);
          remove.title = "Remove";
          remove.append(iconSvg("close"));
          remove.addEventListener("click", () => {
            removed = { key: chip.key, at };
            hooks.remove(chip.key);
          });
          li.append(name, remove);
          return li;
        })
      );
      draw();
      const buttons = [...chipList.querySelectorAll<HTMLElement>(".tasks-tag-remove")];
      // Drawn again by a save that has landed: the same chip keeps focus.
      if (held) buttons.find((b) => b.dataset.focus === held)?.focus({ preventScroll: true });
      if (!removed || chips.some((c) => c.key === removed!.key)) return;
      const { at } = removed;
      removed = null;
      // Its button went with it. With no chip left the line takes focus, not the field, which
      // would bring up a phone's keyboard.
      if (document.activeElement && document.activeElement !== document.body) return;
      (buttons[Math.min(at, buttons.length - 1)] ?? field).focus({ preventScroll: true });
    },
    refresh: () => draw(),
  };
}
