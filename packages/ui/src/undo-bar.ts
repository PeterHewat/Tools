/**
 * The undo bar: one line at the bottom of the page saying what was just removed or cleared, with
 * Undo and ✕. It stays until one of them is pressed, the next removal takes its place, or the
 * app drops it (`dropUndo`) because putting the old state back would lose what came after.
 *
 * It stays above a phone's keyboard, and gives the keyboard focus back to where it was once
 * one of its buttons, which go away with it, has been pressed.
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
  // Where focus was last, outside the bar.
  let before = document.activeElement;
  document.addEventListener(
    "focusin",
    (event) => {
      if (event.target instanceof Element && !bar.contains(event.target)) before = event.target;
    },
    { signal }
  );
  drop = () => {
    drop = () => {};
    listening.abort();
    // Only for the keyboard: on a phone, focus in a field would open its keyboard again.
    const stranded = bar.querySelector(":focus-visible") !== null;
    bar.remove();
    if (stranded && before instanceof HTMLElement && before.isConnected) before.focus();
  };
  const run = () => {
    drop();
    undo();
  };
  // A fixed bar is laid out behind the on-screen keyboard (iOS, and Chrome on Android).
  const viewport = window.visualViewport;
  const lift = () => {
    const covered = innerHeight - viewport!.height - viewport!.offsetTop;
    bar.style.setProperty("--ui-keyboard", `${Math.max(0, Math.round(covered))}px`);
  };
  if (viewport) {
    lift();
    for (const event of ["resize", "scroll"]) viewport.addEventListener(event, lift, { signal });
  }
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
