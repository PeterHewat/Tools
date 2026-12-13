/**
 * The Changes card in JSON mode: the changes in After's document order, each with its path, its
 * kind and the two values, the first 1,000 shown, and the list as text for Copy changes.
 */
import type { JsonNode } from "@tools/json-core";
import { jsonPointer, jsPath, type PathSegment } from "@tools/json-core/path";
import type { JsonChange } from "./json-compare.js";
import type { PathStyle } from "./prefs.js";

/** How many rows the card shows; Previous and Next still visit every change. */
export const LIST_LIMIT = 1000;

/**
 * After's document order: each change where it is in After, a removal after its nearest sibling
 * kept there (several there in Before's order).
 */
export function inOrder(changes: readonly JsonChange[]): JsonChange[] {
  return [...changes].sort(
    (x, y) => x.anchor - y.anchor || (x.spanA?.from ?? 0) - (y.spanA?.from ?? 0)
  );
}

/** A path as the JSON app writes it; the root has a name of its own, both forms being empty. */
export function formatPath(path: readonly PathSegment[], style: PathStyle): string {
  if (!path.length) return "(root)";
  return style === "pointer" ? jsonPointer(path) : jsPath(path);
}

/** One path, or both when the change sits at a different place on each side. */
export function changePath(change: JsonChange, style: PathStyle): string {
  const a = change.pathA && formatPath(change.pathA, style);
  const b = change.pathB && formatPath(change.pathB, style);
  return a && b && a !== b ? `${a} → ${b}` : (a ?? b ?? "");
}

const count = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

/** A scalar as written; a container summarised. */
export function valueText(node: JsonNode | null, text: string): string {
  if (!node) return "";
  if (node.kind === "object") {
    return `object, ${count(new Set(node.members.map((m) => m.key)).size, "key")}`;
  }
  if (node.kind === "array") return `array, ${count(node.items.length, "item")}`;
  return text.slice(node.start, node.end);
}

/** "Showing 1,000 of 4,210" when the list is cut short. */
export function shownNote(total: number): string | null {
  return total > LIST_LIMIT
    ? `Showing ${LIST_LIMIT.toLocaleString("en")} of ${total.toLocaleString("en")}`
    : null;
}

const oneLine = (s: string) => s.replace(/[\t\r\n]+/g, " ");

/** Copy changes: one tab-separated line a change: kind, path, Before's value, After's value. */
export function changesText(
  changes: readonly JsonChange[],
  before: string,
  after: string,
  style: PathStyle
): string {
  return changes
    .map((c) =>
      [c.kind, changePath(c, style), valueText(c.a, before), valueText(c.b, after)]
        .map(oneLine)
        .join("\t")
    )
    .join("\n");
}
