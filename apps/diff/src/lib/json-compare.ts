/**
 * JSON mode's comparison: what two documents mean, not how they are written.
 *
 * Object keys may come in any order (a repeated key counts by its last value); array items keep
 * theirs. A key missing on one side is added or removed, never the same as `null`. Numbers are
 * exact decimals (`1.0` = `1` = `1e0`, `-0` = `0`, no rounding past 2⁵³); strings are compared
 * decoded. A value added or removed is one change however much it holds.
 *
 * Arrays: the items equal at both ends are set aside, then the rest are paired by a Myers diff over
 * fingerprints. Once the comparison's cost cap is spent, items are paired in order instead, and
 * the result is marked approximate. Between pairs, runs of the same length are paired by position (two objects or two
 * arrays compared inside, anything else changed); runs of different lengths are added and removed.
 *
 * Every walk uses an explicit stack, as the parser does, so nesting as deep as `JSON.parse`
 * accepts cannot overflow the call stack.
 */
import type { JsonNode, Member, ObjectNode } from "@tools/json-core";
import type { PathSegment } from "@tools/json-core/path";

export type ChangeKind = "added" | "removed" | "changed";

export interface Span {
  from: number;
  to: number;
}

export interface JsonChange {
  kind: ChangeKind;
  /** Where it is in Before; null when added. */
  pathA: PathSegment[] | null;
  /** Where it is in After; null when removed. */
  pathB: PathSegment[] | null;
  a: JsonNode | null;
  b: JsonNode | null;
  /** What to highlight in each side: the value, with its key when a member was added or removed. */
  spanA: Span | null;
  spanB: Span | null;
  /**
   * Its place in After's document order: where it starts in After, or for a removal the end of
   * its nearest sibling kept in After (the start of its parent there, with none before it).
   */
  anchor: number;
}

export interface Comparison {
  changes: JsonChange[];
  /** An array was too large and different to pair exactly: its items were paired in order. */
  approximate: boolean;
}

/**
 * About 10⁷ steps of the Myers diff, shared by every array of one comparison. The diff's trace
 * counts against it too (one step a number kept), so it also bounds memory: about 40 MB.
 */
export const COST_CAP = 10_000_000;

// ---------- Values ----------

const NUMBER = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** An exact decimal written one way only: sign, digits without leading or trailing zeros, exponent. */
export function canonicalNumber(raw: string): string {
  const m = NUMBER.exec(raw);
  if (!m) return raw;
  const [, sign, int, frac = "", exp = "0"] = m;
  let digits = (int + frac).replace(/^0+/, "");
  if (!digits) return "0";
  const trimmed = digits.replace(/0+$/, "");
  const exponent = BigInt(exp) - BigInt(frac.length) + BigInt(digits.length - trimmed.length);
  digits = trimmed;
  return `${sign}${digits}e${exponent}`;
}

/** A scalar's meaning, as a string that is equal exactly when the values are. */
function scalarKey(node: JsonNode): string {
  switch (node.kind) {
    case "number":
      return "n" + canonicalNumber(node.raw);
    case "string":
      return "s" + (JSON.parse(node.raw) as string);
    case "boolean":
      return "b" + node.raw;
    case "null":
      return "z";
    default:
      return "";
  }
}

// ---------- Fingerprints ----------

/** Two 32-bit lanes folded into 53 bits (cyrb53's mixing). */
function finish(h1: number, h2: number): number {
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

class Hasher {
  h1: number;
  h2: number;
  constructor(seed: number) {
    this.h1 = 0xdeadbeef ^ seed;
    this.h2 = 0x41c6ce57 ^ seed;
  }
  word(n: number): this {
    this.h1 = Math.imul(this.h1 ^ n, 2654435761);
    this.h2 = Math.imul(this.h2 ^ n, 1597334677);
    return this;
  }
  string(s: string): this {
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
    return this.word(s.length);
  }
  hash(h: number): this {
    return this.word(h >>> 0).word(Math.floor(h / 4294967296));
  }
  get value(): number {
    return finish(this.h1, this.h2);
  }
}

/** An object's members by key, the last of a repeated key counting. */
type Members = Map<string, Member>;

interface Tree {
  hash: Map<JsonNode, number>;
  members: Map<ObjectNode, Members>;
}

function membersOf(node: ObjectNode): Members {
  const map: Members = new Map();
  for (const m of node.members) map.set(m.key, m);
  return map;
}

/** Fingerprints of every value, bottom up: an object's over its keys sorted. */
function fingerprint(root: JsonNode): Tree {
  const hash = new Map<JsonNode, number>();
  const members = new Map<ObjectNode, Members>();
  const stack: { node: JsonNode; done: boolean }[] = [{ node: root, done: false }];
  while (stack.length) {
    const top = stack.pop()!;
    const { node } = top;
    if (node.kind === "object") {
      if (!top.done) {
        const map = membersOf(node);
        members.set(node, map);
        stack.push({ node, done: true });
        for (const m of map.values()) stack.push({ node: m.value, done: false });
      } else {
        const map = members.get(node)!;
        const h = new Hasher(1);
        for (const key of [...map.keys()].sort())
          h.string(key).hash(hash.get(map.get(key)!.value)!);
        hash.set(node, h.word(map.size).value);
      }
    } else if (node.kind === "array") {
      if (!top.done) {
        stack.push({ node, done: true });
        for (const item of node.items) stack.push({ node: item, done: false });
      } else {
        const h = new Hasher(2);
        for (const item of node.items) h.hash(hash.get(item)!);
        hash.set(node, h.word(node.items.length).value);
      }
    } else {
      hash.set(node, new Hasher(3).string(scalarKey(node)).value);
    }
  }
  return { hash, members };
}

// ---------- Equality ----------

/** Same meaning: fingerprints first, then a full comparison to confirm. */
function equal(a: JsonNode, b: JsonNode, ta: Tree, tb: Tree): boolean {
  const stack: [JsonNode, JsonNode][] = [[a, b]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (ta.hash.get(x) !== tb.hash.get(y) || x.kind !== y.kind) return false;
    if (x.kind === "object" && y.kind === "object") {
      const mx = ta.members.get(x)!;
      const my = tb.members.get(y)!;
      if (mx.size !== my.size) return false;
      for (const [key, m] of mx) {
        const other = my.get(key);
        if (!other) return false;
        stack.push([m.value, other.value]);
      }
    } else if (x.kind === "array" && y.kind === "array") {
      if (x.items.length !== y.items.length) return false;
      for (let i = 0; i < x.items.length; i++) stack.push([x.items[i], y.items[i]]);
    } else if (scalarKey(x) !== scalarKey(y)) {
      return false;
    }
  }
  return true;
}

// ---------- Pairing array items ----------

/**
 * The pairs of a Myers diff (O(ND)) of two sequences, ascending, and the steps it took; null past
 * `cap` steps, counting the numbers its trace keeps.
 */
export function myersPairs(
  n: number,
  m: number,
  same: (i: number, j: number) => boolean,
  cap = COST_CAP
): { pairs: [number, number][]; steps: number } | null {
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let steps = 0;
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && same(x, y)) {
        x++;
        y++;
        steps++;
      }
      v[offset + k] = x;
      steps++;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
    trace.push(v.slice(offset - d, offset + d + 1));
    steps += 2 * d + 1;
    if (steps > cap) return null;
  }
  const pairs: [number, number][] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const prev = trace[d - 1];
    const at = (k: number) => prev[k + d - 1];
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) pairs.push([--x, --y]);
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) pairs.push([--x, --y]);
  return { pairs: pairs.reverse(), steps };
}

// ---------- The comparison ----------

/** A path kept as a chain, written out only for the changes found. */
interface PathLink {
  up: PathLink | null;
  seg: PathSegment;
}

function pathOf(link: PathLink | null): PathSegment[] {
  const path: PathSegment[] = [];
  for (let l = link; l; l = l.up) path.push(l.seg);
  return path.reverse();
}

const span = (node: JsonNode): Span => ({ from: node.start, to: node.end });
const memberSpan = (m: Member): Span => ({ from: m.keyStart, to: m.value.end });
const isContainer = (node: JsonNode) => node.kind === "object" || node.kind === "array";

interface Task {
  a: JsonNode;
  b: JsonNode;
  pathA: PathLink | null;
  pathB: PathLink | null;
}

export function compareJson(rootA: JsonNode, rootB: JsonNode, cap = COST_CAP): Comparison {
  const ta = fingerprint(rootA);
  const tb = fingerprint(rootB);
  const changes: JsonChange[] = [];
  let approximate = false;
  let budget = cap;
  const link = (up: PathLink | null, seg: PathSegment): PathLink => ({ up, seg });

  const removed = (node: JsonNode, at: PathLink, spanA: Span, anchor: number) =>
    changes.push({
      kind: "removed",
      pathA: pathOf(at),
      pathB: null,
      a: node,
      b: null,
      spanA,
      spanB: null,
      anchor,
    });
  const added = (node: JsonNode, at: PathLink, spanB: Span) =>
    changes.push({
      kind: "added",
      pathA: null,
      pathB: pathOf(at),
      a: null,
      b: node,
      spanA: null,
      spanB,
      anchor: spanB.from,
    });

  const stack: Task[] = [{ a: rootA, b: rootB, pathA: null, pathB: null }];
  while (stack.length) {
    const { a, b, pathA, pathB } = stack.pop()!;
    if (equal(a, b, ta, tb)) continue;
    if (a.kind === "object" && b.kind === "object") {
      const ma = ta.members.get(a)!;
      const mb = tb.members.get(b)!;
      /** End of the last member seen in Before's order that After keeps. */
      let kept = b.start;
      for (const [key, m] of ma) {
        const other = mb.get(key);
        if (!other) {
          removed(m.value, link(pathA, key), memberSpan(m), kept);
          continue;
        }
        kept = other.value.end;
        stack.push({
          a: m.value,
          b: other.value,
          pathA: link(pathA, key),
          pathB: link(pathB, key),
        });
      }
      for (const [key, m] of mb) {
        if (!ma.has(key)) added(m.value, link(pathB, key), memberSpan(m));
      }
    } else if (a.kind === "array" && b.kind === "array") {
      const x = a.items;
      const y = b.items;
      const pair = (i: number, j: number) =>
        stack.push({ a: x[i], b: y[j], pathA: link(pathA, i), pathB: link(pathB, j) });
      // Equal ends set aside.
      let start = 0;
      while (start < x.length && start < y.length && equal(x[start], y[start], ta, tb)) start++;
      let endX = x.length;
      let endY = y.length;
      while (endX > start && endY > start && equal(x[endX - 1], y[endY - 1], ta, tb)) {
        endX--;
        endY--;
      }
      const n = endX - start;
      const m = endY - start;
      const matches = myersPairs(
        n,
        m,
        (i, j) =>
          ta.hash.get(x[start + i]) === tb.hash.get(y[start + j]) &&
          equal(x[start + i], y[start + j], ta, tb),
        budget
      );
      budget = matches ? budget - matches.steps : 0;
      let i = start;
      let j = start;
      /** End of the last item After keeps, where a removal after it is placed. */
      let kept = start > 0 ? y[start - 1].end : b.start;
      /** Paired by position: compared inside when both are objects or arrays, else changed. */
      const byPosition = (count: number) => {
        for (const end = i + count; i < end; i++, j++) {
          if (isContainer(x[i]) && x[i].kind === y[j].kind) pair(i, j);
          else if (!equal(x[i], y[j], ta, tb)) {
            changes.push({
              kind: "changed",
              pathA: pathOf(link(pathA, i)),
              pathB: pathOf(link(pathB, j)),
              a: x[i],
              b: y[j],
              spanA: span(x[i]),
              spanB: span(y[j]),
              anchor: y[j].start,
            });
          }
          kept = y[j].end;
        }
      };
      const whole = (toI: number, toJ: number) => {
        for (; i < toI; i++) removed(x[i], link(pathA, i), span(x[i]), kept);
        for (; j < toJ; j++) added(y[j], link(pathB, j), span(y[j]));
      };
      /** A run of unpaired items: the same length on both sides pairs by position. */
      const run = (toI: number, toJ: number) => {
        if (toI - i === toJ - j) byPosition(toI - i);
        else whole(toI, toJ);
      };
      if (matches) {
        for (const [mi, mj] of matches.pairs) {
          run(start + mi, start + mj);
          kept = y[start + mj].end;
          i = start + mi + 1;
          j = start + mj + 1;
        }
        run(endX, endY);
      } else {
        // Past the cap: paired in order, and what is left over added or removed.
        approximate = true;
        byPosition(Math.min(n, m));
        whole(endX, endY);
      }
    } else {
      changes.push({
        kind: "changed",
        pathA: pathOf(pathA),
        pathB: pathOf(pathB),
        a,
        b,
        spanA: span(a),
        spanB: span(b),
        anchor: b.start,
      });
    }
  }
  return { changes, approximate };
}
