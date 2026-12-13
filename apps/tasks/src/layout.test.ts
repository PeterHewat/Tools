import { describe, expect, test } from "bun:test";
import {
  EMPTY_FROZEN,
  keepRow,
  listNames,
  placeAllRows,
  placeRows,
  reorder,
  settle,
  settleAll,
  tickEffect,
  tickMessage,
  unlocksOf,
  waitsOf,
} from "./layout.js";
import { addTask, addTaskAfter, tick, untick } from "./model.js";
import type { Project, Task } from "./types.js";

/** "B:A,C" is task B after A and C; "*3B" is B done at time 3 ("*B" at time 1). */
function make(...specs: string[]): Project {
  const tasks = specs.map((spec): Task => {
    const done = /^\*(\d*)/.exec(spec);
    const [id, after = ""] = spec.slice(done ? done[0].length : 0).split(":");
    return {
      id,
      title: id,
      note: "",
      doneAt: done ? Number(done[1] || 1) : null,
      after: after ? after.split(",") : [],
      tags: [],
    };
  });
  return { id: "p", name: "Home", tasks };
}

describe("settle", () => {
  test("splits into ready, blocked and done, done most recent first", () => {
    const p = make("*1A", "B:A", "C:B", "*5D", "E:D,C", "*3F");
    const f = settle(p);
    expect(f.ready).toEqual(["B"]);
    expect(f.blocked).toEqual(["C", "E"]);
    expect(f.done).toEqual(["D", "F", "A"]);
    expect(f.waits).toEqual({ C: ["B"], E: ["C"] });
    expect(f.unlocks).toEqual({ B: ["C"] });
  });
});

describe("placeRows", () => {
  test("a ticked row stays where it was until the view settles", () => {
    const before = make("A", "B:A", "C");
    const frozen = settle(before);
    const after = tick(before, "A", 9);
    expect(placeRows(frozen, after)).toEqual({ ready: ["A", "C"], blocked: ["B"], done: [] });
    expect(settle(after)).toMatchObject({ ready: ["B", "C"], blocked: [], done: ["A"] });
  });

  test("an unticked row stays in Done until the view settles", () => {
    const before = make("*A", "B:A");
    const rows = placeRows(settle(before), untick(before, "A"));
    expect(rows).toEqual({ ready: ["B"], blocked: [], done: ["A"] });
  });

  test("drops tasks that are gone", () => {
    const rows = placeRows(settle(make("A", "B")), make("B"));
    expect(rows.ready).toEqual(["B"]);
  });

  test("places tasks added elsewhere in their section, at their place in the order", () => {
    const frozen = settle(make("A", "C", "*2D"));
    const now = make("A", "B", "C", "X:A", "*2D", "*5E", "*1F");
    expect(placeRows(frozen, now)).toEqual({
      ready: ["A", "B", "C"],
      blocked: ["X"],
      done: ["E", "D", "F"],
    });
  });

  test("a next step typed in the quick-add field goes straight to Blocked, under its step", () => {
    let p = make("A", "Z");
    const frozen = settle(p);
    p = addTaskAfter(p, "B", "B", "A");
    p = addTaskAfter(p, "C", "C", "B");
    p = addTask(p, "D", "D");
    expect(placeRows(frozen, p)).toEqual({ ready: ["A", "Z", "D"], blocked: ["B", "C"], done: [] });
  });
});

describe("waitsOf", () => {
  test("a frozen blocked row keeps naming what it waited on", () => {
    const p = make("A", "B", "C:A,B");
    const frozen = settle(p);
    const now = tick(p, "A", 3);
    expect(waitsOf(frozen, now, "C")).toEqual(["A", "B"]);
    expect(waitsOf(settle(now), now, "C")).toEqual(["B"]);
  });

  test("a row frozen in Ready names nothing, even once a reopened task holds it up", () => {
    const p = make("*A", "B:A");
    const frozen = settle(p);
    expect(waitsOf(frozen, untick(p, "A"), "B")).toEqual([]);
  });

  test("a row not frozen names what it waits on now", () => {
    const p = make("*A", "B", "C:A,B");
    expect(waitsOf(EMPTY_FROZEN, p, "C")).toEqual(["B"]);
  });
});

describe("unlocksOf", () => {
  test("a frozen To do row keeps naming what it unlocked, even once it is ticked", () => {
    const p = make("A", "B:A", "C");
    const frozen = settle(p);
    const now = tick(p, "A", 3);
    expect(unlocksOf(frozen, now, "A")).toEqual(["B"]);
    expect(unlocksOf(settle(now), now, "A")).toEqual([]);
  });

  test("each task another needs names it, and goes on naming it as the others are ticked", () => {
    const p = make("A", "C", "B:A,C");
    const frozen = settle(p);
    expect(unlocksOf(frozen, p, "A")).toEqual(["B"]);
    expect(unlocksOf(frozen, p, "C")).toEqual(["B"]);
    const now = tick(p, "A", 3);
    expect(unlocksOf(settle(now), now, "C")).toEqual(["B"]);
  });

  test("a frozen To do row gains nothing from a link made since, until the view settles", () => {
    const frozen = settle(make("A", "B"));
    const now = make("A", "B:A");
    expect(unlocksOf(frozen, now, "A")).toEqual([]);
    expect(unlocksOf(settle(now), now, "A")).toEqual(["B"]);
  });

  test("a row not frozen names what it unlocks now; a task gone since is dropped", () => {
    const p = make("A", "B:A");
    expect(unlocksOf(EMPTY_FROZEN, p, "A")).toEqual(["B"]);
    expect(unlocksOf(settle(p), make("A"), "A")).toEqual([]);
  });
});

describe("All projects", () => {
  test("keeps ticked rows and adds tasks ready elsewhere", () => {
    const p = make("A", "B:A", "C");
    const frozen = settleAll([p]);
    expect(placeAllRows(frozen, tick(p, "A", 2))).toEqual(["A", "C"]);
    const other = { ...make("X", "Y:X"), id: "q" };
    expect(placeAllRows(frozen, other)).toEqual(["X"]);
  });

  test("a row keeps naming what it unlocked at the last settle", () => {
    const p = make("A", "B:A", "C", "D:C,A");
    const frozen = settleAll([p]);
    const now = tick(p, "A", 2);
    expect(unlocksOf(frozen[p.id], now, "A")).toEqual(["B", "D"]);
    expect(unlocksOf(frozen[p.id], now, "C")).toEqual(["D"]);
  });
});

describe("tickEffect and its message", () => {
  test("names what a tick unlocked", () => {
    const p = make("A", "B:A", "C:A", "D:A", "E:A", "F:A,G", "G");
    const after = tick(p, "A", 2);
    const effect = tickEffect(p, after, "A");
    expect(effect.unlocked.map((t) => t.id)).toEqual(["B", "C", "D", "E"]);
    expect(effect.waiting).toEqual([]);
    const a = after.tasks[0];
    expect(tickMessage(a, effect)).toBe("Unlocked: B, C and 2 more");
    expect(tickMessage(a, effect, "Home")).toBe("Unlocked in Home: B, C and 2 more");
  });

  test("names what waits for a reopened task again", () => {
    const p = make("*A", "B:A", "*C:A");
    const after = untick(p, "A");
    const effect = tickEffect(p, after, "A");
    expect(effect.waiting.map((t) => t.id)).toEqual(["B"]);
    expect(tickMessage(after.tasks[0], effect)).toBe("Waiting again for A: B");
  });

  test("says nothing when nothing else changed", () => {
    const p = make("A", "B");
    const after = tick(p, "A", 2);
    expect(tickMessage(after.tasks[0], tickEffect(p, after, "A"))).toBe("");
  });

  test("listNames", () => {
    expect(listNames([])).toBe("");
    expect(listNames(["A"])).toBe("A");
    expect(listNames(["A", "B"])).toBe("A and B");
    expect(listNames(["A", "B", "C"])).toBe("A, B and C");
    expect(listNames(["Paint walls", "Sand walls", "C", "D", "E"])).toBe(
      "Paint walls, Sand walls and 3 more"
    );
  });
});

describe("reorder", () => {
  test("puts rows in the project's order again, each keeping its section", () => {
    const p = make("A", "B", "C");
    const frozen = { ...settle(p), ready: ["A", "B"], blocked: ["C"] };
    const moved = { ...p, tasks: [p.tasks[2], p.tasks[1], p.tasks[0]] };
    expect(reorder(frozen, moved)).toMatchObject({ ready: ["B", "A"], blocked: ["C"] });
  });
});

describe("keepRow", () => {
  test("a ticked row opened at once stays in Ready, at its place, until the next settle", () => {
    const p = make("A", "B", "C");
    const before = settle(p);
    const after = tick(p, "B", 5);
    const shown = placeRows(before, after);
    const kept = keepRow(settle(after), before, shown, after, "B");
    expect(placeRows(kept, after)).toEqual({ ready: ["A", "B", "C"], blocked: [], done: [] });
    expect(waitsOf(kept, after, "B")).toEqual([]);
    expect(unlocksOf(kept, after, "B")).toEqual([]);
    // The next settle puts it in Done.
    expect(placeRows(settle(after), after).done).toEqual(["B"]);
  });

  test("a row waiting again stays in Ready; a row unlocked stays in Blocked with its waits", () => {
    const p = make("*A", "B:A", "C", "D:C");
    const before = settle(p);
    const after = tick(untick(p, "A"), "C", 2);
    const shown = placeRows(before, after);
    expect(shown).toEqual({ ready: ["B", "C"], blocked: ["D"], done: ["A"] });
    const keptB = keepRow(settle(after), before, shown, after, "B");
    expect(placeRows(keptB, after).ready).toEqual(["A", "B", "D"]);
    const keptD = keepRow(settle(after), before, shown, after, "D");
    expect(placeRows(keptD, after).blocked).toEqual(["B", "D"]);
    expect(waitsOf(keptD, after, "D")).toEqual(["C"]);
  });

  test("a To do row being edited keeps what it unlocked when it was shown", () => {
    // Shown unlocking nothing, A gains a step that needs it alone: the row does not change.
    const p = make("A", "B");
    const before = settle(p);
    const opened = keepRow(settle(p), before, placeRows(before, p), p, "A");
    const edited = addTaskAfter(p, "C", "C", "A");
    expect(unlocksOf(opened, edited, "A")).toEqual([]);
    // Ticked before it was opened, it still names what it unlocked.
    const q = make("A", "B:A");
    const was = settle(q);
    const ticked = tick(q, "A", 2);
    const kept = keepRow(settle(ticked), was, placeRows(was, ticked), ticked, "A");
    expect(unlocksOf(kept, ticked, "A")).toEqual(["B"]);
  });

  test("a task not shown is left as settled", () => {
    const p = make("A");
    const next = settle(p);
    expect(keepRow(next, next, { ready: [], blocked: [], done: [] }, p, "A")).toBe(next);
  });
});
