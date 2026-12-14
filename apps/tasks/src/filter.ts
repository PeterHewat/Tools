/**
 * The tag filter: a button in the header that opens a menu of the tags in the view. Each tag
 * toggles, and the menu stays open so several can be chosen. A task is shown when it has every
 * chosen tag (see `matchesTags`). The button is hidden until the view has a tag.
 *
 * In a project the same menu renames and deletes a tag on every task. All projects only filters:
 * the same spelling in two projects is two tags.
 */
import { bindMenu, byId, iconSvg } from "@tools/ui";
import { sameTag } from "./tags.js";

export interface TagFilterActions {
  /** Replaces the selection. */
  set(tags: readonly string[]): void;
  /** Renames a tag on every task of the open project. */
  rename(tag: string): void;
  /** Deletes a tag from every task of the open project. */
  remove(tag: string): void;
}

export interface TagFilter {
  /**
   * The tags in use and the ones chosen. Hides the button when there are none in use.
   * `manage` shows Rename and Delete, for a project rather than All projects.
   */
  update(known: readonly string[], selected: readonly string[], manage: boolean): void;
}

export function bindTagFilter(actions: TagFilterActions): TagFilter {
  const button = byId<HTMLButtonElement>("tags-button");
  const label = byId("tags-button-label");
  const menu = byId("tags-menu");
  let known: readonly string[] = [];
  let selected: readonly string[] = [];
  let manage = false;

  const item = (text: string, on: boolean, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ui-menu-item";
    const mark = document.createElement("span");
    mark.className = "tasks-menu-gap";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = on ? "✓" : "";
    const span = document.createElement("span");
    span.className = "tasks-menu-text";
    span.textContent = text;
    b.append(mark, span);
    if (on) {
      b.setAttribute("role", "checkbox");
      b.setAttribute("aria-checked", "true");
    } else if (text !== "Clear") {
      b.setAttribute("role", "checkbox");
      b.setAttribute("aria-checked", "false");
    }
    b.addEventListener("click", run);
    return b;
  };

  const action = (label: string, run: () => void, icon = false) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = icon ? "tasks-tag-menu-action tasks-tag-menu-icon" : "tasks-tag-menu-action";
    b.setAttribute("aria-label", label);
    b.title = label;
    b.addEventListener("click", run);
    return b;
  };

  const fill = () => {
    // Drawn again under the button that has focus, which its counterpart then takes.
    const buttons = () => [...menu.querySelectorAll("button")];
    const held = buttons().findIndex((b) => b === document.activeElement);
    const name = held < 0 ? "" : buttons()[held].textContent + buttons()[held].title;
    const heading = document.createElement("div");
    heading.className = "ui-menu-label";
    heading.textContent = "Filter tasks by tag";
    const items: HTMLElement[] = [heading];
    for (const tag of known) {
      const on = selected.some((t) => sameTag(t, tag));
      const toggle = item(tag, on, () =>
        actions.set(on ? selected.filter((t) => !sameTag(t, tag)) : [...selected, tag])
      );
      if (!manage) {
        items.push(toggle);
        continue;
      }
      const row = document.createElement("div");
      row.className = "tasks-tag-menu-row";
      const rename = action(`Rename ${tag}`, () => actions.rename(tag), true);
      rename.append(iconSvg("edit"));
      const remove = action(`Delete ${tag}`, () => actions.remove(tag), true);
      remove.classList.add("tasks-tag-menu-delete");
      remove.append(iconSvg("trash"));
      row.append(toggle, rename, remove);
      items.push(row);
    }
    if (selected.length) items.push(item("Clear", false, () => actions.set([])));
    menu.replaceChildren(...items);
    if (held >= 0)
      (buttons().find((b) => b.textContent + b.title === name) ?? buttons()[0])?.focus();
  };

  const { close } = bindMenu(button, menu, { onOpen: fill });

  return {
    update(nextKnown, nextSelected, canManage) {
      known = nextKnown;
      selected = nextSelected;
      manage = canManage;
      button.hidden = known.length === 0;
      if (button.hidden) close();
      label.textContent = selected.length === 0 ? "Tags" : selected.join(", ");
      button.setAttribute("aria-pressed", String(selected.length > 0));
      button.setAttribute(
        "aria-label",
        selected.length === 0
          ? "Tags"
          : `Tags: ${selected.join(", ")}. Showing tasks with every one.`
      );
      if (menu.matches(":popover-open")) fill();
    },
  };
}
