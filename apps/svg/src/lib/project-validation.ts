/** Structural checks at file boundaries, before data reaches geometry or DOM code. */
export const plainId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z][\w-]*$/.test(value);

export const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const nonnegative = (value: unknown) => finite(value) && value >= 0;
const positive = (value: unknown) => finite(value) && value > 0;
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value);
const numbers = (value: unknown): value is number[] => Array.isArray(value) && value.every(finite);
const point = (value: unknown) => record(value) && finite(value.x) && finite(value.y);
const anchor = (value: unknown) =>
  record(value) &&
  point(value) &&
  typeof value.smooth === "boolean" &&
  (value.hIn === null || point(value.hIn)) &&
  (value.hOut === null || point(value.hOut));

export function validGeometry(el: Record<string, unknown>): boolean {
  if (
    !optional(el.name, (v) => typeof v === "string") ||
    !optional(el.rotation, finite) ||
    !optional(el.hidden, (v) => typeof v === "boolean") ||
    !optional(el.locked, (v) => typeof v === "boolean") ||
    !optional(el.fillRule, (v) => v === "evenodd") ||
    !optional(el.dash, (v) => Array.isArray(v) && v.every(nonnegative))
  )
    return false;
  switch (el.type) {
    case "path": {
      if (!Array.isArray(el.points) || !el.points.every(anchor) || typeof el.closed !== "boolean")
        return false;
      const length = el.points.length;
      return optional(
        el.subpaths,
        (v) =>
          numbers(v) &&
          v.every((n, i) => Number.isInteger(n) && n > 0 && n < length && (i === 0 || n > v[i - 1]))
      );
    }
    case "polyline":
    case "polygon":
      return Array.isArray(el.points) && el.points.every(point);
    case "line":
      return [el.x1, el.y1, el.x2, el.y2].every(finite);
    case "rect":
      return (
        [el.x, el.y].every(finite) &&
        [el.width, el.height, el.rx].every(nonnegative) &&
        optional(el.ry, nonnegative)
      );
    case "ellipse":
      return [el.cx, el.cy].every(finite) && [el.rx, el.ry].every(nonnegative);
    case "text":
      return (
        [el.x, el.y].every(finite) &&
        positive(el.fontSize) &&
        typeof el.text === "string" &&
        typeof el.fontFamily === "string" &&
        ["start", "middle", "end"].includes(String(el.anchor))
      );
    default:
      return false;
  }
}

/**
 * A stored shape with what earlier versions of the app could get wrong put right, so one bad
 * number does not keep a whole drawing from opening: a position that is not a number becomes 0,
 * as does a size that is not one or is negative, and a text without a usable size or anchor gets
 * the default one. Anything else that is wrong is left for `validGeometry` to refuse.
 */
export function repairGeometry(raw: Record<string, unknown>): Record<string, unknown> {
  if (validGeometry(raw)) return raw;
  const el = structuredClone(raw);
  const wrong = (v: unknown) => v === null || (typeof v === "number" && !Number.isFinite(v));
  const position = (...keys: string[]) => {
    for (const key of keys) if (wrong(el[key])) el[key] = 0;
  };
  const size = (...keys: string[]) => {
    for (const key of keys) if (wrong(el[key]) || (el[key] as number) < 0) el[key] = 0;
  };
  if (wrong(el.rotation)) delete el.rotation;
  switch (el.type) {
    case "line":
      position("x1", "y1", "x2", "y2");
      break;
    case "rect":
      position("x", "y");
      size("width", "height", "rx");
      if (el.ry !== undefined) size("ry");
      break;
    case "ellipse":
      position("cx", "cy");
      size("rx", "ry");
      break;
    case "text":
      position("x", "y");
      if (wrong(el.fontSize) || (el.fontSize as number) <= 0) el.fontSize = 48;
      if (!["start", "middle", "end"].includes(String(el.anchor))) el.anchor = "start";
      break;
    case "polyline":
    case "polygon":
      if (Array.isArray(el.points))
        el.points = el.points.map((p) =>
          record(p) ? { ...p, x: wrong(p.x) ? 0 : p.x, y: wrong(p.y) ? 0 : p.y } : p
        );
      break;
  }
  return el;
}

/** The same for a reference image: where it sits, and the size it was read at. */
export function repairImage(raw: Record<string, unknown>): Record<string, unknown> {
  if (validImage(raw)) return raw;
  const img = { ...raw };
  const wrong = (v: unknown) => v === null || (typeof v === "number" && !Number.isFinite(v));
  for (const key of ["x", "y", "rotation"]) if (wrong(img[key])) img[key] = 0;
  for (const key of ["scaleX", "scaleY"]) if (wrong(img[key])) img[key] = 1;
  if (!positive(img.naturalWidth) || !positive(img.naturalHeight)) {
    delete img.naturalWidth;
    delete img.naturalHeight;
  }
  return img;
}

export function validImage(img: Record<string, unknown>): boolean {
  return (
    [img.x, img.y, img.scaleX, img.scaleY, img.rotation].every(finite) &&
    typeof img.name === "string" &&
    typeof img.fileName === "string" &&
    typeof img.visible === "boolean" &&
    optional(img.naturalWidth, positive) &&
    optional(img.naturalHeight, positive)
  );
}

export function validCollections(doc: Record<string, unknown>): boolean {
  const dictionary = (value: unknown, check: (v: unknown) => boolean) =>
    optional(
      value,
      (v) => record(v) && Object.entries(v).every(([id, item]) => plainId(id) && check(item))
    );
  return (
    record(doc.grid) &&
    positive(doc.grid.step) &&
    typeof doc.grid.visible === "boolean" &&
    typeof doc.grid.snap === "boolean" &&
    dictionary(doc.groupNames, (v) => typeof v === "string") &&
    dictionary(doc.groupHues, finite) &&
    optional(doc.guides, (v) => record(v) && numbers(v.x) && numbers(v.y))
  );
}
