/**
 * The Changes card in JSON mode: the changes in After's document order, each with its path, its
 * kind and the two values, the first 1,000 shown, and the list as text for Copy changes.
 */
import { formatCount, plural } from "@tools/ui";
import type { JsonNode } from "@tools/json-core";
import { formatPath, type PathStyle } from "@tools/json-core/path";
import type { JsonChange } from "./json-compare.js";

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

/** One path, or both when the change sits at a different place on each side. */
export function changePath(change: JsonChange, style: PathStyle): string {
  const a = change.pathA && formatPath(change.pathA, style);
  const b = change.pathB && formatPath(change.pathB, style);
  return a && b && a !== b ? `${a} → ${b}` : (a ?? b ?? "");
}

/** A scalar as written; a container summarised. */
export function valueText(node: JsonNode | null, text: string): string {
  if (!node) return "";
  if (node.kind === "object") {
    return `object, ${plural(new Set(node.members.map((m) => m.key)).size, "key")}`;
  }
  if (node.kind === "array") return `array, ${plural(node.items.length, "item")}`;
  return text.slice(node.start, node.end);
}

/** "Showing 1,000 of 4,210" when the list is cut short. */
export function shownNote(total: number): string | null {
  return total > LIST_LIMIT ? `Showing ${formatCount(LIST_LIMIT)} of ${formatCount(total)}` : null;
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
