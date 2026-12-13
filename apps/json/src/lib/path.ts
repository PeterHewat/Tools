/**
 * Where a value sits in a document: the value at an offset, and the path to it. Writing a path
 * down (`jsPath`, `jsonPointer`) is `@tools/json-core`'s, shared with Diff.
 */
import type { PathSegment } from "@tools/json-core/path";
import type { JsonNode } from "./ast.js";

export interface Located {
  node: JsonNode;
  path: PathSegment[];
  /** The values from the root down to `node`, both included. */
  chain: JsonNode[];
}

/** The deepest value at `offset`, and the path to it. A key belongs to its value. */
export function nodeAt(root: JsonNode, offset: number): Located {
  const path: PathSegment[] = [];
  const chain: JsonNode[] = [root];
  let node = root;
  for (;;) {
    if (node.kind === "object") {
      const k = node.members.findIndex((m) => m.keyStart <= offset && offset <= m.value.end);
      if (k < 0) break;
      path.push(node.members[k].key);
      node = node.members[k].value;
      chain.push(node);
    } else if (node.kind === "array") {
      const k = node.items.findIndex((v) => v.start <= offset && offset <= v.end);
      if (k < 0) break;
      path.push(k);
      node = node.items[k];
      chain.push(node);
    } else {
      break;
    }
  }
  return { node, path, chain };
}
