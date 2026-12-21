/**
 * Lengths as an SVG file writes them, into the one unit the document has: a pixel, which is SVG's
 * own user unit. `10mm` is 37.8 of them, and `50%` is half of the drawing it is in.
 */

/** Pixels in one of each CSS absolute unit: 96 to the inch. */
const PX: Readonly<Record<string, number>> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  pt: 96 / 72,
  pc: 16,
};

const LENGTH = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(%|[a-z]+)?\s*$/i;

/** Without the dust a conversion leaves: 25.4mm is 96. */
const tidy = (n: number) => +n.toFixed(6);

/**
 * A length in pixels. `whole` is what a percentage is of. Null for what cannot be told from the
 * length alone: a percentage of nothing known, a unit that follows the font or the window.
 */
export function lengthPx(raw: string | null, whole?: number): number | null {
  const m = LENGTH.exec(raw ?? "");
  if (!m) return null;
  const value = Number(m[1]);
  const unit = m[2]?.toLowerCase();
  if (!unit) return value;
  if (unit === "%") return whole === undefined ? null : tidy((value / 100) * whole);
  const px = PX[unit];
  return px === undefined ? null : tidy(value * px);
}

/** As `lengthPx`, falling back to the number the text starts with; NaN when it has none. */
export const readLength = (raw: string | null): number => lengthPx(raw) ?? parseFloat(raw ?? "");

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An element's viewBox, or null when it has none that shows anything. */
export function viewBoxOf(el: Element): ViewBox | null {
  const parts = (el.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [x, y, width, height] = parts as [number, number, number, number];
  if (parts.length !== 4 || !(width > 0 && height > 0)) return null;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  return { x: x || 0, y: y || 0, width, height };
}

/** The size, in its own units, of what an `<svg>` or `<symbol>` holds; null when it says none. */
export function viewportSize(el: Element): { width: number; height: number } | null {
  const box = viewBoxOf(el);
  if (box) return { width: box.width, height: box.height };
  const width = lengthPx(el.getAttribute("width"));
  const height = lengthPx(el.getAttribute("height"));
  return width && height && width > 0 && height > 0 ? { width, height } : null;
}

/** What is placed by lengths, and so may be placed by percentages or units. */
const PLACED = new Set(["rect", "circle", "ellipse", "line", "text", "use", "svg"]);

/** The attributes that are lengths, by what a percentage in them is of. */
const ACROSS = ["x", "x1", "x2", "cx", "rx", "width"];
const DOWN = ["y", "y1", "y2", "cy", "ry", "height"];

/**
 * Rewrites every length attribute inside `svg` as a plain number of pixels, so the rest of the
 * import reads numbers. It runs while nested viewports are still there: a percentage is of the
 * nearest one. Returns how many percentages had no size to be of, and were left as they are.
 */
export function resolveLengths(svg: Element): number {
  let unresolved = 0;
  const visit = (parent: Element, size: ReturnType<typeof viewportSize>) => {
    // A radius is a share of the diagonal, over the square root of two, as SVG has it.
    const round = size ? Math.hypot(size.width, size.height) / Math.SQRT2 : undefined;
    for (const el of parent.children) {
      const tag = el.tagName.toLowerCase();
      const resolve = (name: string, whole: number | undefined) => {
        const raw = el.getAttribute(name);
        if (!raw) return;
        const px = lengthPx(raw, whole);
        if (px !== null) el.setAttribute(name, String(px));
        else if (raw.trim().endsWith("%")) unresolved++;
      };
      if (PLACED.has(tag)) {
        for (const name of ACROSS) resolve(name, size?.width);
        for (const name of DOWN) resolve(name, size?.height);
        resolve("r", round);
      }
      visit(el, (tag === "svg" || tag === "symbol" ? viewportSize(el) : null) ?? size);
    }
  };
  visit(svg, viewportSize(svg));
  return unresolved;
}
