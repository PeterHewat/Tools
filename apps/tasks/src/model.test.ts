import { describe, expect, test } from "bun:test";
import {
  addTaskUnlocked,
  linkOptions,
  addLink,
  addTask,
  addTaskAfter,
  addTaskBefore,
  blockedBy,
  deleteTask,
  editTask,
  isReady,
  isValidOrder,
  moveDown,
  moveNextTo,
  moveReady,
  moveToTop,
  moveUp,
  newId,
  offersAdd,
  readyIds,
  removeLink,
  deleteTag,
  renameTag,
  setTags,
  tick,
  unlocks,
  untick,
  validateProject,
  wouldLoop,
} from "./model.js";
import type { Project, Task } from "./types.js";

/**
 * A project from specs in order: "B:A,C" is task B after A and C; a leading "*" marks it done.
 * IDs and titles are the same, so the order reads as a string.
 */
function make(...specs: string[]): Project {
  const tasks = specs.map((spec): Task => {
    const done = spec.startsWith("*");
    const [id, after = ""] = spec.slice(done ? 1 : 0).split(":");
    return {
      id,
      title: id,
      note: "",
      doneAt: done ? 1 : null,
      after: after ? after.split(",") : [],
      tags: [],
    };
  });
  return deepFreeze({ id: "p", name: "Test", tasks });
}

const order = (p: Project) => p.tasks.map((t) => t.id).join(" ");
const task = (p: Project, id: string) => p.tasks.find((t) => t.id === id)!;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

describe("ready and blocked", () => {
  const p = make("*A", "B:A", "C:B", "D", "E:A,D");

  test("a task is ready when every task it comes after is done", () => {
    expect(readyIds(p)).toEqual(["B", "D"]);
    expect(isReady(p, "B")).toBe(true);
    expect(isReady(p, "A")).toBe(false);
    expect(isReady(p, "E")).toBe(false);
  });

  test("unlocks names what ticking the task alone would make ready, in the project's order", () => {
    // D is the last thing E waits on; B unlocks C. A is done and unlocks nothing more.
    expect(unlocks(p, "D").map((t) => t.id)).toEqual(["E"]);
    expect(unlocks(p, "B").map((t) => t.id)).toEqual(["C"]);
    expect(unlocks(p, "A")).toEqual([]);
    // F waits on G and H: neither alone unlocks it, until the other is done.
    const q = make("G", "H", "F:G,H", "*I", "J:G,I", "*K:G");
    expect(unlocks(q, "G").map((t) => t.id)).toEqual(["J"]);
    expect(unlocks(tick(q, "H", 2), "G").map((t) => t.id)).toEqual(["F", "J"]);
  });

  test("blocked names only the direct links that are not done", () => {
    expect(blockedBy(p, "E").map((t) => t.id)).toEqual(["D"]);
    expect(blockedBy(p, "C").map((t) => t.id)).toEqual(["B"]);
    expect(blockedBy(p, "B")).toEqual([]);
  });

  test("a blocked task can be ticked", () => {
    const ticked = tick(p, "C", 5);
    expect(task(ticked, "C").doneAt).toBe(5);
    expect(readyIds(ticked)).toEqual(["B", "D"]);
  });

  test("reopening a task changes that task alone (A, B, C with A and B done)", () => {
    const abc = make("*A", "*B:A", "C:B");
    expect(readyIds(abc)).toEqual(["C"]);
    const reopened = untick(abc, "A");
    expect(task(reopened, "A").doneAt).toBeNull();
    expect(task(reopened, "B").doneAt).toBe(1);
    expect(readyIds(reopened)).toEqual(["A", "C"]);
    // Reopening B instead makes C wait for it again.
    expect(readyIds(untick(abc, "B"))).toEqual(["B"]);
  });

  test("unknown IDs throw", () => {
    expect(() => isReady(p, "Z")).toThrow();
    expect(() => tick(p, "Z", 1)).toThrow();
  });
});

describe("loops", () => {
  const p = make("A", "B:A", "C:B", "D");

  test("a task cannot come after itself or anything that comes after it", () => {
    expect(wouldLoop(p, "A", "A")).toBe(true);
    expect(wouldLoop(p, "A", "B")).toBe(true);
    expect(wouldLoop(p, "A", "C")).toBe(true);
    expect(wouldLoop(p, "C", "A")).toBe(false);
    expect(wouldLoop(p, "D", "C")).toBe(false);
    expect(wouldLoop(p, "A", "D")).toBe(false);
  });

  test("needs lists every other task, marking loops and existing links", () => {
    const options = linkOptions(p, "B", "needs");
    expect(options.map((o) => [o.task.id, o.loop, o.linked])).toEqual([
      ["A", false, true],
      ["C", true, false],
      ["D", false, false],
    ]);
  });

  test("unlocks lists every other task: what it comes after would loop, what comes after it is linked", () => {
    const options = linkOptions(p, "B", "unlocks");
    expect(options.map((o) => [o.task.id, o.loop, o.linked])).toEqual([
      ["A", true, false],
      ["C", false, true],
      ["D", false, false],
    ]);
  });

  test("After… offers to add a title unless a pickable task has it", () => {
    const options = linkOptions(p, "B", "needs");
    expect(offersAdd(options, " d ")).toBe(false);
    expect(offersAdd(options, "Paint")).toBe(true);
    // C would loop and A is already linked, so neither can be picked.
    expect(offersAdd(options, "c")).toBe(true);
    expect(offersAdd(options, "A")).toBe(true);
    expect(offersAdd(options, "  ")).toBe(false);
  });
});

describe("adding", () => {
  test("steps added under Unlocks keep the order they were typed in", () => {
    let q = addTask({ id: "p", name: "Home", tasks: [] }, "A", "Insulate");
    q = addTask(q, "Z", "Other");
    q = addTaskUnlocked(q, "B", "Fit", "A");
    q = addTaskUnlocked(q, "C", "Hang", "A");
    q = addTaskUnlocked(q, "D", "Tape", "A");
    expect(q.tasks.map((t) => t.id)).toEqual(["A", "B", "C", "D", "Z"]);
    expect(q.tasks.slice(1, 4).every((t) => t.after.join() === "A")).toBe(true);
    expect(isValidOrder(q)).toBe(true);
  });

  test("a task without a tag is ready and goes at the end", () => {
    const p = addTask(make("A", "B:A"), "C", "  Paint  ");
    expect(order(p)).toBe("A B C");
    expect(task(p, "C")).toEqual({
      id: "C",
      title: "Paint",
      note: "",
      doneAt: null,
      after: [],
      tags: [],
    });
  });

  test("a tagged task comes after the tag and goes directly below it, building a chain", () => {
    let p = make("A", "B", "C");
    p = addTaskAfter(p, "A1", "A1", "A");
    p = addTaskAfter(p, "A2", "A2", "A1");
    expect(order(p)).toBe("A A1 A2 B C");
    expect(task(p, "A2").after).toEqual(["A1"]);
    expect(isValidOrder(p)).toBe(true);
  });

  test("a forgotten step goes directly above the task, which then comes after it", () => {
    const p = addTaskBefore(make("A", "G:A", "Z"), "N", "New", "G");
    expect(order(p)).toBe("A N G Z");
    expect(task(p, "G").after).toEqual(["A", "N"]);
    expect(task(p, "N").after).toEqual([]);
    expect(isValidOrder(p)).toBe(true);
  });

  test("an empty title or a taken ID is refused", () => {
    expect(() => addTask(make("A"), "B", "  ")).toThrow();
    expect(() => addTask(make("A"), "A", "Again")).toThrow();
  });

  test("newId gives distinct IDs", () => {
    expect(newId()).not.toBe(newId());
  });
});

describe("links", () => {
  test("a link to a task above leaves the order alone", () => {
    const p = addLink(make("A", "B", "C"), "C", "A")!;
    expect(order(p)).toBe("A B C");
    expect(task(p, "C").after).toEqual(["A"]);
  });

  test("a link to a task below moves the task, and what comes after it, to just below that one", () => {
    // T is followed by D (after T) and Z (after T but already below U); X and Y are unrelated.
    const p = addLink(make("T", "X", "D:T", "Y", "U", "Z:T", "W"), "T", "U")!;
    expect(order(p)).toBe("X Y U T D Z W");
    expect(isValidOrder(p)).toBe(true);
  });

  test("a link that would make a loop is refused, and an existing one changes nothing", () => {
    const p = make("A", "B:A");
    expect(addLink(p, "A", "B")).toBeNull();
    expect(addLink(p, "A", "A")).toBeNull();
    expect(addLink(p, "B", "A")).toBe(p);
  });

  test("removing a link keeps the order", () => {
    const p = removeLink(make("A", "B", "C:A,B"), "C", "A");
    expect(order(p)).toBe("A B C");
    expect(task(p, "C").after).toEqual(["B"]);
  });
});

describe("deleting", () => {
  test("a task that is not done passes its links on, without duplicates", () => {
    const p = deleteTask(make("A", "B", "M:A,B", "C:M,A", "D:M"), "M");
    expect(order(p)).toBe("A B C D");
    expect(task(p, "C").after).toEqual(["A", "B"]);
    expect(task(p, "D").after).toEqual(["A", "B"]);
  });

  test("a done task is only removed", () => {
    const p = deleteTask(make("A", "*M:A", "C:M"), "M");
    expect(order(p)).toBe("A C");
    expect(task(p, "C").after).toEqual([]);
    expect(readyIds(p)).toEqual(["A", "C"]);
  });
});

describe("moves", () => {
  test("move up passes blocked tasks; those that do not come after it stay behind", () => {
    const p = make("P", "R:P", "Q");
    const { project, stoppedBy } = moveUp(p, "Q", readyIds(p));
    expect(order(project)).toBe("Q P R");
    expect(stoppedBy).toBeUndefined();
  });

  test("done tasks it comes after go up with it", () => {
    const p = make("U", "*D", "X", "T:D");
    expect(order(moveUp(p, "T", readyIds(p)).project)).toBe("U D T X");
    expect(order(moveToTop(p, "T", readyIds(p)).project)).toBe("D T U X");
  });

  test("a task it comes after that is not done stops the move just below it", () => {
    // Buy paint was ticked out of order: Prime is done, Buy paint is not.
    const p = make("U", "Buy paint", "X", "*Prime:Buy paint", "T:Prime");
    expect(readyIds(p)).toEqual(["U", "Buy paint", "X", "T"]);
    const top = moveToTop(p, "T", readyIds(p));
    expect(order(top.project)).toBe("U Buy paint Prime T X");
    expect(top.stoppedBy).toBe("Buy paint");
    // Directly below it already, the move changes nothing and still says why.
    const again = moveUp(top.project, "T", readyIds(top.project));
    expect(again.project).toBe(top.project);
    expect(again.stoppedBy).toBe("Buy paint");
  });

  test("move down takes what comes after it along, below it", () => {
    const p = make("T", "B:T", "C", "V");
    expect(order(moveDown(p, "T", readyIds(p)).project)).toBe("C T B V");
    expect(order(moveReady(p, "T", readyIds(p), 2).project)).toBe("C V T B");
  });

  test("move down never passes a task that comes after it", () => {
    const p = make("T", "*D:T", "V:D");
    const { project, stoppedBy } = moveDown(p, "T", readyIds(p));
    expect(project).toBe(p);
    expect(stoppedBy).toBeUndefined();
  });

  test("moves count only the listed ready tasks", () => {
    const p = make("A", "B", "C", "G:A,C");
    // B is not listed (it became ready after the view settled): moving C up passes it too.
    expect(order(moveUp(p, "C", ["A", "C"]).project)).toBe("C A B G");
    expect(order(moveUp(p, "C", readyIds(p)).project)).toBe("A C B G");
  });

  test("the listed tasks are taken in the project's order, whatever order they come in", () => {
    const p = make("A", "B", "C");
    expect(order(moveReady(p, "C", ["C", "A", "B"], 1).project)).toBe("A C B");
    expect(order(moveUp(p, "C", ["B", "C", "A"]).project)).toBe("A C B");
  });

  test("a drop takes the target task's place in the project as it is when saved", () => {
    const p = make("A", "B", "C");
    expect(order(moveNextTo(p, "A", readyIds(p), "B").project)).toBe("B A C");
    // Another tab put C first since the rows were drawn: A still lands where B is.
    const q = make("C", "A", "B");
    expect(order(moveNextTo(q, "A", ["A", "B", "C"], "B").project)).toBe("C B A");
    expect(order(moveNextTo(q, "B", ["A", "B", "C"], "C").project)).toBe("B C A");
    // A target gone or not ready moves nothing.
    expect(moveNextTo(p, "A", readyIds(p), "Z").project).toBe(p);
  });

  test("a task that is not ready, not listed or already at the end does not move", () => {
    const p = make("A", "B:A", "C");
    expect(moveUp(p, "B", ["A", "B", "C"]).project).toBe(p);
    expect(moveUp(p, "C", ["A"]).project).toBe(p);
    expect(moveToTop(p, "A", readyIds(p)).project).toBe(p);
    expect(moveDown(p, "C", readyIds(p)).project).toBe(p);
  });
});

describe("validation", () => {
  test("a sound project has no problems", () => {
    expect(validateProject(make("A", "B:A", "*C:A,B"))).toEqual([]);
    expect(isValidOrder(make("A", "B:A"))).toBe(true);
    expect(isValidOrder(make("B:A", "A"))).toBe(false);
  });

  test("every problem is named by title", () => {
    const p = make("A:A", "B:A,A", "C:Gone", "D:E", "E:D", "F:G", "G", "A");
    expect(validateProject(p)).toEqual([
      "Two tasks have the ID A.",
      "“A” comes after itself.",
      "“B” comes after “A” twice.",
      "“C” comes after a task that is missing.",
      "“D” is above “E”, which it comes after.",
      "“F” is above “G”, which it comes after.",
      "“D”, “E” wait on each other in a loop.",
    ]);
  });

  test("a task with no title is reported by ID", () => {
    const p: Project = { id: "p", name: "x", tasks: [{ ...make("A").tasks[0], title: " " }] };
    expect(validateProject(p)).toEqual(["Task A has no title."]);
  });
});

/** A small seeded PRNG (mulberry32), so a failure can be replayed. */
function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("random sequences keep the project sound", () => {
  for (let seed = 1; seed <= 150; seed++) {
    test(`seed ${seed}`, () => {
      const random = prng(seed);
      const int = (n: number) => Math.floor(random() * n);
      const pick = <T>(items: readonly T[]): T | undefined => items[int(items.length)];
      let next = 0;
      let p = deepFreeze<Project>({ id: "p", name: "Random", tasks: [] });
      const log: string[] = [];

      for (let step = 0; step < 80; step++) {
        const before = JSON.stringify(p);
        const ids = p.tasks.map((t) => t.id);
        const any = pick(ids);
        let result: Project | null = p;
        const op = int(p.tasks.length < 3 ? 3 : 12);
        if (op === 0 || !any) {
          result = addTask(p, `t${next++}`, "Task");
          log.push("add");
        } else if (op === 1) {
          result = addTaskAfter(p, `t${next++}`, "Task", any);
          log.push(`add after ${any}`);
        } else if (op === 2) {
          result = addTaskBefore(p, `t${next++}`, "Task", any);
          log.push(`add before ${any}`);
        } else if (op <= 4) {
          const other = pick(ids)!;
          result = addLink(p, any, other);
          log.push(`link ${any} after ${other}`);
          expect(result === null).toBe(wouldLoop(p, any, other));
        } else if (op === 5) {
          const other = pick(task(p, any).after);
          if (other) result = removeLink(p, any, other);
          log.push(`unlink ${any} ${other}`);
        } else if (op <= 7) {
          result = random() < 0.7 ? tick(p, any, step) : untick(p, any);
          log.push(`toggle ${any}`);
        } else if (op === 8) {
          result = deleteTask(p, any);
          log.push(`delete ${any}`);
        } else {
          // A move among the listed ready tasks: all of them, or some (the rest not shown yet).
          const listed = random() < 0.5 ? readyIds(p) : readyIds(p).filter(() => random() < 0.6);
          const t = pick(listed);
          if (!t) continue;
          const from = listed.indexOf(t);
          const to = int(listed.length);
          const r = moveReady(p, t, listed, to);
          result = r.project;
          log.push(`move ${t} ${from}→${to} in ${listed.join(",")}`);
          checkMove(p, r.project, t, listed, from, to, r.stoppedBy);
        }

        expect(JSON.stringify(p)).toBe(before);
        if (result === null) continue;
        const problems = validateProject(result);
        if (problems.length) throw new Error(`${problems.join(" ")}\nafter: ${log.join("; ")}`);
        expect(isValidOrder(result)).toBe(true);
        expect(new Set(result.tasks.map((x) => x.id)).size).toBe(result.tasks.length);
        p = deepFreeze(result);
      }
    });
  }
});

/** What a move promises about the listed ready tasks and about the tasks it did not pass. */
function checkMove(
  p: Project,
  moved: Project,
  t: string,
  listed: string[],
  from: number,
  to: number,
  stoppedBy?: string
) {
  const shown = (q: Project) => {
    const ids = order(q).split(" ");
    return [...listed].sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
  };
  const after = shown(moved);
  if (to < from && stoppedBy === undefined) expect(after.indexOf(t)).toBe(to);
  // Moving down, the listed tasks passed that come after it stay below it.
  const along = listed.slice(from + 1, to + 1).filter((id) => wouldLoop(p, t, id)).length;
  if (to > from) expect(after.indexOf(t)).toBe(to - along);
  if (stoppedBy !== undefined) {
    expect(wouldLoop(p, stoppedBy, t)).toBe(true);
    expect(task(p, stoppedBy).doneAt).toBeNull();
  }
  // Tasks outside the stretch between the task and its target keep their places.
  const a = p.tasks.findIndex((x) => x.id === t);
  const b = p.tasks.findIndex((x) => x.id === listed[to]);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  p.tasks.forEach((x, i) => {
    if (i < lo || i > hi) expect(moved.tasks[i].id).toBe(x.id);
  });
  expect(readyIds(moved).sort()).toEqual(readyIds(p).sort());
}

describe("setTags", () => {
  test("keeps a tag's first spelling and ignores a repeat", () => {
    let p = addTask({ id: "p", name: "P", tasks: [] }, "a", "A");
    p = setTags(p, "a", ["Electrical"]);
    p = addTask(p, "b", "B");
    p = setTags(p, "b", [" electrical ", "Electrical", "cellar"]);
    expect(p.tasks[1].tags).toEqual(["Electrical", "cellar"]);
    expect(setTags(p, "b", ["Electrical", "cellar"])).toBe(p);
  });

  test("renames a tag everywhere, and merges when the new name is one already used", () => {
    let p = addTask({ id: "p", name: "P", tasks: [] }, "a", "A");
    p = setTags(p, "a", ["Electrical", "cellar"]);
    p = addTask(p, "b", "B");
    p = setTags(p, "b", ["electrical"]);
    const renamed = renameTag(p, "electrical", "wiring");
    expect(renamed.tasks.map((t) => t.tags)).toEqual([["wiring", "cellar"], ["wiring"]]);
    const merged = renameTag(renamed, "cellar", "Wiring");
    expect(merged.tasks[0].tags).toEqual(["wiring"]);
    expect(renameTag(merged, "wiring", "Wiring").tasks[0].tags).toEqual(["Wiring"]);
    expect(renameTag(merged, "wiring", "wiring")).toBe(merged);
    expect(renameTag(merged, "missing", "other")).toBe(merged);
  });

  test("deletes a tag from every task", () => {
    let p = addTask({ id: "p", name: "P", tasks: [] }, "a", "A");
    p = setTags(p, "a", ["cellar", "electrical"]);
    p = addTask(p, "b", "B");
    p = setTags(p, "b", ["CELLAR"]);
    const gone = deleteTag(p, "cellar");
    expect(gone.tasks.map((t) => t.tags)).toEqual([["electrical"], []]);
    expect(deleteTag(gone, "cellar")).toBe(gone);
  });
});

describe("editTask", () => {
  test("trims the title, keeps the note and refuses an empty title", () => {
    const p = addTask({ id: "p", name: "P", tasks: [] }, "a", "A");
    const q = editTask(p, "a", "  Buy paint ", "white");
    expect(q.tasks[0]).toMatchObject({ title: "Buy paint", note: "white" });
    expect(editTask(q, "a", "Buy paint", "white")).toBe(q);
    expect(() => editTask(q, "a", "  ", "")).toThrow();
  });
  test("removeLink returns the same project when there is no such link", () => {
    const p = addTask({ id: "p", name: "P", tasks: [] }, "a", "A");
    expect(removeLink(p, "a", "zz")).toBe(p);
  });
});

test("validateProject handles a very long chain without overflowing the stack", () => {
  const n = 50_000;
  const tasks = Array.from({ length: n }, (_, i) => ({
    id: `t${i}`,
    title: `T${i}`,
    note: "",
    doneAt: null,
    after: i ? [`t${i - 1}`] : [],
    tags: [],
  }));
  expect(validateProject({ id: "p", name: "P", tasks })).toEqual([]);
  tasks[0].after = [`t${n - 1}`];
  expect(validateProject({ id: "p", name: "P", tasks }).some((m) => m.includes("loop"))).toBe(true);
});
