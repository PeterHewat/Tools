/**
 * The on-screen keyboard. Where the browser lays the page out behind the keyboard (iOS, and
 * Chrome on Android by default), a fixed bar at the bottom stays under it. This follows
 * `visualViewport`: the part of the layout viewport the keyboard covers is `--tasks-keyboard`,
 * which lifts the bar at the bottom and pads the list and its scroll margin by as much. When the
 * keyboard opens or resizes, a field in the list (the task editor's) left under it is scrolled
 * back above it. Where `visualViewport` is missing, nothing changes.
 */

/**
 * Whether a key press belongs to text still being composed (an input method, dictation): its
 * Enter or Backspace is the composition's, not a command.
 */
export const composing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;

/** Room kept between a field being typed in and the top of the keyboard, in px. */
const MARGIN = 12;

export function followKeyboard(list: HTMLElement): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const root = document.documentElement;
  let covered = 0;

  const place = () => {
    const next = Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));
    if (next === covered) return;
    covered = next;
    root.style.setProperty("--tasks-keyboard", `${next}px`);
  };

  viewport.addEventListener("scroll", place);
  viewport.addEventListener("resize", () => {
    place();
    const field = document.activeElement;
    if (!covered || !(field instanceof HTMLElement) || !list.contains(field)) return;
    const below =
      field.getBoundingClientRect().bottom - (viewport.offsetTop + viewport.height - MARGIN);
    if (below > 0) window.scrollBy({ top: below, behavior: "instant" });
  });
}
