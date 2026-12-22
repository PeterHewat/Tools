/**
 * The header's menus and its collapse levels.
 *
 * The header is one row. As it narrows, after the build's own step ("‹ Tools Diff" to "‹", at the
 * catalog's `compactHeader`), View and Swap fold into "⋯" below `FOLD_VIEW`, and below `PHONE`
 * Text / JSON and the Settings cog fold into it too, leaving "‹", Previous, the counter, Next,
 * "⋯", the theme switch and Help. The widths are measured on the built app; styles.css holds the same numbers in its media queries (a test keeps them together), so
 * the first paint is already right. "⋯" holds every section; CSS shows those whose controls have
 * left the bar.
 */
import { bindMenu, bindToolHelp, byId, isOn, setOn, setPressed } from "@tools/ui";
import type { Mode } from "./session.js";
import { ignoresAny, type Ignore } from "./line-compare.js";
import type { PathStyle } from "@tools/json-core/path";
import type { ViewChoice } from "./prefs.js";

/** Below this width View and Swap fold into "⋯". */
export const FOLD_VIEW = 588;
/** Below this width the phone layout: Text / JSON and Settings fold into "⋯" too. */
export const PHONE = 482;

export interface HeaderState {
  mode: Mode;
  view: ViewChoice;
  foldUnchanged: boolean;
  wrap: boolean;
  pathStyle: PathStyle;
  ignore: Ignore;
}

export interface HeaderActions {
  mode(mode: Mode): void;
  view(view: ViewChoice): void;
  swap(): void;
  foldUnchanged(on: boolean): void;
  wrap(on: boolean): void;
  pathStyle(style: PathStyle): void;
  ignore(what: keyof Ignore, on: boolean): void;
}

const all = <T extends Element = HTMLButtonElement>(selector: string) => [
  ...document.querySelectorAll<T>(selector),
];

export interface Header {
  /** Shows the state in every copy of each control: the bar, its menus and "⋯". */
  show(state: HeaderState): void;
}

export function bindHeader(actions: HeaderActions): Header {
  bindToolHelp("diff");
  const viewMenu = bindMenu(byId("view-btn"), byId("view-menu"));
  const settings = bindMenu(byId("settings-btn"), byId("settings-menu"), { align: "end" });
  const more = bindMenu(byId("more-btn"), byId("more-menu"), { align: "end" });
  const closeAll = () => {
    viewMenu.close();
    settings.close();
    more.close();
  };

  for (const b of all("button[data-mode]")) {
    b.addEventListener("click", () => actions.mode(b.dataset.mode as Mode));
  }
  for (const b of all("[data-mode-choice]")) {
    b.addEventListener("click", () => {
      closeAll();
      actions.mode(b.dataset.modeChoice as Mode);
    });
  }
  for (const b of all("[data-view-choice]")) {
    b.addEventListener("click", () => {
      closeAll();
      const choice = b.dataset.viewChoice;
      actions.view(choice === "split" || choice === "unified" ? choice : null);
    });
  }
  byId("swap").addEventListener("click", () => actions.swap());
  for (const b of all("[data-action=swap]")) {
    b.addEventListener("click", () => {
      closeAll();
      actions.swap();
    });
  }
  for (const b of all("[data-setting]")) {
    b.addEventListener("click", () => {
      const on = !isOn(b);
      if (b.dataset.setting === "fold") actions.foldUnchanged(on);
      else actions.wrap(on);
    });
  }
  for (const b of all("[data-path-style]")) {
    b.addEventListener("click", () => actions.pathStyle(b.dataset.pathStyle as PathStyle));
  }
  for (const b of all("[data-ignore]")) {
    b.addEventListener("click", () => actions.ignore(b.dataset.ignore as keyof Ignore, !isOn(b)));
  }

  return {
    show(state) {
      for (const b of all("button[data-mode]")) setPressed(b, b.dataset.mode === state.mode);
      const radio = (b: HTMLElement, on: boolean) => {
        b.setAttribute("aria-checked", String(on));
        b.querySelector(".diff-check")!.textContent = on ? "✓" : "";
      };
      for (const b of all("[data-mode-choice]")) radio(b, b.dataset.modeChoice === state.mode);
      // JSON and Ignore compare in two plain editors: there is no view to choose.
      const plain = state.mode === "json" || ignoresAny(state.ignore);
      byId<HTMLButtonElement>("view-btn").disabled = plain;
      for (const b of all("[data-view-choice]")) {
        radio(b, (b.dataset.viewChoice === "auto" ? null : b.dataset.viewChoice) === state.view);
        b.disabled = plain;
      }
      for (const b of all("[data-ignore]"))
        setOn(b, state.ignore[b.dataset.ignore as keyof Ignore]);
      for (const b of all("[data-setting]")) {
        setOn(b, b.dataset.setting === "fold" ? state.foldUnchanged : state.wrap);
      }
      for (const b of all("[data-path-style]")) radio(b, b.dataset.pathStyle === state.pathStyle);
    },
  };
}
