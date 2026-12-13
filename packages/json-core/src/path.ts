/**
 * Where a value sits in a document, as a path of keys and indices, and the two ways of writing
 * one down: JavaScript (`data.shapes[3].id`) and JSON Pointer (`/data/shapes/3/id`). Shared by
 * the apps that show paths (JSON, Diff).
 */

export type PathSegment = string | number;

const IDENT = /^[A-Za-z_$][\w$]*$/;

/** `data.shapes[3].id`, with bracket quotes for keys that are not identifiers. Empty at the root. */
export function jsPath(path: readonly PathSegment[]): string {
  return path
    .map((seg, k) =>
      typeof seg === "number"
        ? `[${seg}]`
        : IDENT.test(seg)
          ? (k ? "." : "") + seg
          : `[${JSON.stringify(seg)}]`
    )
    .join("");
}

/** RFC 6901: `/data/shapes/3/id`, with `~` and `/` escaped. Empty at the root. */
export function jsonPointer(path: readonly PathSegment[]): string {
  return path.map((seg) => "/" + String(seg).replace(/~/g, "~0").replace(/\//g, "~1")).join("");
}
