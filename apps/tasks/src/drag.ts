/**
 * Dragging a ready task by its handle within a project's Ready list. Pointer
 * events, so a mouse, a pen and a finger work alike; only the handle is `touch-action: none`, so
 * the list still scrolls under a finger anywhere else. The other rows make room as the row passes
 * them, and the list scrolls when the row is held near the top or bottom of the screen. An open
 * task folds to its title while it is dragged (styles.css), so it moves as a closed one does. Where it
 * lands is worked out in `drop.ts`; what the drop does is the app's.
 */
import { gapIndex } from "./drop.js";

export interface DragHooks {
  /** The row was dropped: `rows` are the list's task IDs top to bottom, `gap` the drop. */
  drop(taskId: string, rows: string[], gap: number): void;
  /** The drag ended, dropped or not: what was held back can be drawn now. */
  ended(): void;
  /** The part of the screen the list shows in, between the header and the field at the bottom. */
  edges(): { top: number; bottom: number };
}

export interface Drag {
  active(): boolean;
}

/** How close to an edge the row has to be held for the list to scroll, and how fast at most. */
const EDGE = 56;
const SPEED = 14;

interface Held {
  pointerId: number;
  handle: HTMLElement;
  row: HTMLElement;
  list: HTMLElement;
  others: HTMLElement[];
  /** Where the row was in the list, among all its rows. */
  from: number;
  mids: number[];
  height: number;
  /** The row's middle and the pointer when the drag started, in page coordinates. */
  center: number;
  startY: number;
  clientY: number;
  gap: number;
  frame: number;
}

const pageY = (clientY: number) => clientY + window.scrollY;

export function bindDrag(root: HTMLElement, hooks: DragHooks): Drag {
  let held: Held | null = null;

  function place() {
    if (!held) return;
    const dy = pageY(held.clientY) - held.startY;
    held.row.style.transform = `translateY(${dy}px)`;
    held.gap = gapIndex(held.mids, held.center + dy);
    const { from, gap, height } = held;
    held.others.forEach((other, i) => {
      const shift = i >= from && i < gap ? -height : i >= gap && i < from ? height : 0;
      other.style.transform = shift ? `translateY(${shift}px)` : "";
    });
  }

  function scroll() {
    if (!held) return;
    const { top, bottom } = hooks.edges();
    const y = held.clientY;
    const by =
      y < top + EDGE
        ? -SPEED * Math.min(1, (top + EDGE - y) / EDGE)
        : y > bottom - EDGE
          ? SPEED * Math.min(1, (y - (bottom - EDGE)) / EDGE)
          : 0;
    if (by) {
      const before = window.scrollY;
      window.scrollBy({ top: by, behavior: "instant" });
      if (window.scrollY !== before) place();
    }
    held.frame = requestAnimationFrame(scroll);
  }

  function end(dropped: boolean) {
    if (!held) return;
    const h = held;
    held = null;
    cancelAnimationFrame(h.frame);
    if (h.handle.hasPointerCapture(h.pointerId)) h.handle.releasePointerCapture(h.pointerId);
    h.row.removeAttribute("data-dragging");
    delete h.list.dataset.dragList;
    for (const r of [h.row, ...h.others]) r.style.transform = "";
    if (dropped) {
      const rows = [...h.list.querySelectorAll<HTMLElement>(":scope > [data-row]")].map(
        (r) => r.dataset.row!
      );
      hooks.drop(h.row.dataset.row!, rows, h.gap);
    }
    hooks.ended();
  }

  root.addEventListener("pointerdown", (e) => {
    if (held || e.button !== 0) return;
    const handle = (e.target as Element).closest<HTMLElement>(".tasks-handle:not([data-off])");
    const row = handle?.closest<HTMLElement>("[data-row]");
    const list = row?.parentElement;
    if (!handle || !row || !list?.hasAttribute("data-drag") || row.hasAttribute("data-done"))
      return;
    e.preventDefault();
    // Read first: folding an open task can shorten the page and scroll it.
    const startY = pageY(e.clientY);
    row.dataset.dragging = "";
    list.dataset.dragList = "";
    const rows = [...list.querySelectorAll<HTMLElement>(":scope > [data-row]")];
    const others = rows.filter((r) => r !== row);
    const mid = (r: HTMLElement) => {
      const box = r.getBoundingClientRect();
      return pageY(box.top + box.height / 2);
    };
    const box = row.getBoundingClientRect();
    held = {
      pointerId: e.pointerId,
      handle,
      row,
      list,
      others,
      from: rows.indexOf(row),
      mids: others.map(mid),
      height: box.height,
      center: mid(row),
      startY,
      clientY: e.clientY,
      gap: rows.indexOf(row),
      frame: 0,
    };
    handle.setPointerCapture(e.pointerId);
    place();
    held.frame = requestAnimationFrame(scroll);
  });

  root.addEventListener("pointermove", (e) => {
    if (!held || e.pointerId !== held.pointerId) return;
    held.clientY = e.clientY;
    place();
  });
  root.addEventListener("pointerup", (e) => {
    if (held && e.pointerId === held.pointerId) end(true);
  });
  // Capture lost without a pointerup (the pointerup's own release comes after `end`), or the
  // window left: the row goes back.
  const cancel = (e: PointerEvent) => {
    if (held && e.pointerId === held.pointerId) end(false);
  };
  root.addEventListener("pointercancel", cancel);
  root.addEventListener("lostpointercapture", cancel);
  window.addEventListener("blur", () => end(false));
  // Before the page sees it: Escape also closes the open task, which may be the one dragged.
  window.addEventListener(
    "keydown",
    (e) => {
      if (!held || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      end(false);
    },
    true
  );

  return { active: () => held !== null };
}
