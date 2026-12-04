/**
 * When the view settles: `delay` after the last tick or untick, counting only time with no
 * pointer down and no scrolling, so a row never moves under a finger that is about to tick it.
 */

export interface SettleTimer {
  /** A tick or untick: the countdown starts again from the full delay. */
  poke(): void;
  /** Settles now (opening a task, adding one, changing project or view). */
  settleNow(): void;
  /**
   * Settles as soon as nothing is held, after the press that is down (if any) has ended in its
   * click: the quick-add field losing focus to a tap must not move the row being tapped.
   */
  settleSoon(): void;
  /** Whether a settle is waiting. */
  pending(): boolean;
}

/** How long scrolling has to stop before it counts as stopped, where `scrollend` is missing. */
const SCROLL_IDLE = 150;

export function createSettleTimer(delay: number, onSettle: () => void): SettleTimer {
  /** Time still to count, or null when nothing is waiting. */
  let remaining: number | null = null;
  let startedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pointers = new Set<number>();
  let scrolling = false;
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;

  const held = () => pointers.size > 0 || scrolling;

  const stop = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    if (remaining !== null) remaining = Math.max(0, remaining - (performance.now() - startedAt));
  };
  const run = () => {
    if (remaining === null || timer !== undefined || held()) return;
    startedAt = performance.now();
    timer = setTimeout(fire, remaining);
  };
  function fire() {
    timer = undefined;
    remaining = null;
    onSettle();
  }

  window.addEventListener(
    "pointerdown",
    (e) => {
      pointers.add(e.pointerId);
      stop();
    },
    true
  );
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    run();
  };
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  // A pointer that leaves the window with its button down sends no pointerup here.
  window.addEventListener("blur", () => {
    pointers.clear();
    run();
  });

  const scrollEnded = () => {
    clearTimeout(scrollTimer);
    scrolling = false;
    run();
  };
  window.addEventListener(
    "scroll",
    () => {
      scrolling = true;
      stop();
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(scrollEnded, SCROLL_IDLE);
    },
    { capture: true, passive: true }
  );
  window.addEventListener("scrollend", scrollEnded, true);

  return {
    poke() {
      stop();
      remaining = delay;
      run();
    },
    settleNow() {
      stop();
      remaining = null;
      onSettle();
    },
    settleSoon() {
      stop();
      remaining = 0;
      run();
    },
    pending: () => remaining !== null,
  };
}
