/**
 * The project switcher: a `.ui-menu` under a button named after the open project. It lists the
 * projects by name (with All projects above them once there are two or more), makes, renames and
 * deletes projects, and holds Export and Import.
 */
import { bindMenu, byId, iconSvg, type IconName } from "@tools/ui";
import { byName } from "./format.js";
import type { View } from "./prefs.js";
import type { Project } from "./types.js";

export interface MenuActions {
  projects(): readonly Project[];
  view(): View;
  openAll(): void;
  openProject(id: string): void;
  newProject(): void;
  rename(): void;
  remove(): void;
  exportAll(): void;
  importFile(): void;
}

export interface ProjectMenu {
  /** Brings the button's name up to date. */
  update(): void;
  setDisabled(disabled: boolean): void;
}

export function bindProjectMenu(actions: MenuActions): ProjectMenu {
  const button = byId<HTMLButtonElement>("project-button");
  const name = byId("project-name");
  const menu = byId("project-menu");

  const item = (label: string, run: () => void, icon?: IconName, current = false) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ui-menu-item";
    // An item without an icon keeps its room, so every name starts in line.
    if (icon) b.append(iconSvg(icon));
    else b.append(Object.assign(document.createElement("span"), { className: "tasks-menu-gap" }));
    const span = document.createElement("span");
    span.className = "tasks-menu-text";
    span.textContent = label;
    b.append(span);
    if (current) b.setAttribute("aria-current", "true");
    b.addEventListener("click", () => {
      close();
      run();
    });
    return b;
  };
  const label = (text: string) => {
    const div = document.createElement("div");
    div.className = "ui-menu-label";
    div.textContent = text;
    return div;
  };

  const fill = () => {
    const projects = [...actions.projects()].sort(byName);
    const view = actions.view();
    const open = view.kind === "all" ? null : view.projectId;
    const items: HTMLElement[] = [label("Projects")];
    if (projects.length >= 2)
      items.push(item("All projects", actions.openAll, undefined, view.kind === "all"));
    for (const p of projects)
      items.push(item(p.name, () => actions.openProject(p.id), undefined, p.id === open));
    items.push(item("New project…", actions.newProject, "plus"));
    if (open !== null) {
      items.push(label("This project"));
      items.push(item("Rename…", actions.rename));
      items.push(item("Delete…", actions.remove, "trash"));
    }
    items.push(label("Every project"));
    items.push(item("Export", actions.exportAll, "export"));
    items.push(item("Import…", actions.importFile, "import"));
    menu.replaceChildren(...items);
  };
  const { close } = bindMenu(button, menu, { onOpen: fill });

  return {
    update() {
      const view = actions.view();
      const text =
        view.kind === "all"
          ? "All projects"
          : (actions.projects().find((p) => p.id === view.projectId)?.name ?? "");
      name.textContent = text;
      button.setAttribute("aria-label", `Project: ${text}`);
    },
    setDisabled(disabled) {
      button.disabled = disabled;
    },
  };
}
