import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { expect, test } from "bun:test";
import { bindTagFilter } from "./filter.js";

if (typeof document === "undefined") GlobalRegistrator.register();

/** happy-dom has no popover yet. Enough for the menu to open and report that it is open. */
function withPopover(menu: HTMLElement) {
  let open = false;
  menu.showPopover = () => {
    open = true;
  };
  menu.hidePopover = () => {
    open = false;
  };
  const matches = menu.matches.bind(menu);
  menu.matches = ((selectors: string) =>
    selectors === ":popover-open" ? open : matches(selectors)) as typeof menu.matches;
}

test("Rename and Delete show in a project and not in All projects", () => {
  const button = document.createElement("button");
  button.id = "tags-button";
  button.type = "button";
  const label = document.createElement("span");
  label.id = "tags-button-label";
  button.append(label);
  const menu = document.createElement("div");
  menu.id = "tags-menu";
  withPopover(menu);
  document.body.append(button, menu);

  const renamed: string[] = [];
  const removed: string[] = [];
  const filter = bindTagFilter({
    set() {},
    rename(tag) {
      renamed.push(tag);
    },
    remove(tag) {
      removed.push(tag);
    },
  });

  filter.update(["cellar"], [], false);
  button.click();
  expect(menu.textContent).toContain("cellar");
  expect(menu.querySelector("[aria-label='Rename cellar']")).toBeNull();
  expect(menu.querySelector("[aria-label='Delete cellar']")).toBeNull();

  filter.update(["cellar"], [], true);
  expect(menu.querySelector("[aria-label='Rename cellar']")).toBeInstanceOf(HTMLButtonElement);
  menu.querySelector<HTMLButtonElement>("[aria-label='Rename cellar']")!.click();
  menu.querySelector<HTMLButtonElement>("[aria-label='Delete cellar']")!.click();
  expect(renamed).toEqual(["cellar"]);
  expect(removed).toEqual(["cellar"]);

  // bindMenu's Escape listener stays on window: left open, it would swallow later tests' Escape.
  menu.hidePopover();
  button.remove();
  menu.remove();
});
