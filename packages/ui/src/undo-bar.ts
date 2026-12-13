/**
 * The undo bar: one line at the bottom of the page saying what was just removed or cleared, with
 * Undo and ✕. It stays until one of them is pressed, the next removal takes its place, or the
 * app drops it (`dropUndo`) because putting the old state back would lose what came after.
 *
 * Ctrl+Z (⌘Z) presses Undo too, until something is typed: from then on it belongs to the field.
 */
import { iconSvg } from "./icons.js";

let drop = (): void => {};

/** Takes the bar away, if it is up. */
export const dropUndo = (): void => drop();

export function showUndo(message: string, undo: () => void): void {
  drop();
  const bar = document.createElement("div");
  bar.className = "ui-undo";
  bar.setAttribute("role", "status");
  const text = document.createElement("span");
  text.className = "ui-undo-text";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ui-btn ui-btn--small";
  button.textContent = "Undo";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "ui-btn ui-icon-btn";
  close.setAttribute("aria-label", "Dismiss");
  close.title = "Dismiss";
  close.append(iconSvg("close"));
  bar.append(text, button, close);
  document.body.append(bar);
  // Written once the region is in the page, so it is announced.
  text.textContent = message;

  const listening = new AbortController();
  const { signal } = listening;
  drop = () => {
    drop = () => {};
    listening.abort();
    bar.remove();
  };
  const run = () => {
    drop();
    undo();
  };
  button.addEventListener("click", run);
  close.addEventListener("click", drop);
  let typed = false;
  document.addEventListener("input", () => (typed = true), { capture: true, signal });
  document.addEventListener(
    "keydown",
    (event) => {
      if (typed || event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      run();
    },
    { capture: true, signal }
  );
}
