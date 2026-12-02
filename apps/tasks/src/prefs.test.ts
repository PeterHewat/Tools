import { afterEach, describe, expect, test } from "bun:test";
import {
  FOLDED,
  decodePrefs,
  decodeView,
  prunePrefs,
  readPrefs,
  readView,
  resolveView,
  unfoldedIn,
  withUnfolded,
  writePrefs,
  writeView,
} from "./prefs.js";
import type { Project, Task } from "./types.js";

const g = globalThis as unknown as { localStorage?: Storage; sessionStorage?: Storage };

function memory(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (k) => void items.delete(k),
    setItem: (k, v) => void items.set(k, String(v)),
  };
}

afterEach(() => {
  delete g.localStorage;
  delete g.sessionStorage;
});

const task = (id: string): Task => ({ id, title: id, note: "", doneAt: null, after: [] });
const project = (id: string, name: string, tasks: Task[] = []): Project => ({ id, name, tasks });

describe("prefs", () => {
  test("default when missing or unreadable, field by field", () => {
    expect(decodePrefs(undefined)).toEqual({ lastProject: null, unfolded: {} });
    expect(decodePrefs([1])).toEqual({ lastProject: null, unfolded: {} });
    expect(
      decodePrefs({
        lastProject: 3,
        unfolded: {
          a: { blocked: true },
          b: "x",
          c: { blocked: false, done: false },
          d: { done: true, blocked: 1 },
        },
        other: true,
      })
    ).toEqual({
      lastProject: null,
      unfolded: { a: { blocked: true, done: false }, d: { blocked: false, done: true } },
    });
  });

  test("keep odd project IDs as entries, never as the object's prototype", () => {
    const prefs = decodePrefs(JSON.parse('{"unfolded":{"__proto__":{"done":true}}}'));
    expect(Object.keys(prefs.unfolded)).toEqual(["__proto__"]);
    expect(unfoldedIn(prefs, "__proto__")).toEqual({ blocked: false, done: true });
    expect(unfoldedIn(prefs, "toString")).toEqual(FOLDED);
    expect(unfoldedIn(prefs, "blocked")).toEqual(FOLDED);
  });

  test("come back as written", () => {
    g.localStorage = memory();
    expect(readPrefs()).toEqual({ lastProject: null, unfolded: {} });
    const prefs = withUnfolded({ lastProject: "a", unfolded: {} }, "a", {
      blocked: true,
      done: false,
    });
    writePrefs(prefs);
    expect(readPrefs()).toEqual(prefs);
    expect(g.localStorage.getItem("tools.tasks.prefs")).not.toBeNull();
  });

  test("sections start folded and an all-folded entry is dropped", () => {
    let prefs = decodePrefs(undefined);
    expect(unfoldedIn(prefs, "a")).toEqual(FOLDED);
    prefs = withUnfolded(prefs, "a", { blocked: false, done: true });
    expect(unfoldedIn(prefs, "a")).toEqual({ blocked: false, done: true });
    prefs = withUnfolded(prefs, "a", FOLDED);
    expect(prefs.unfolded).toEqual({});
  });

  test("pruning drops deleted projects", () => {
    const prefs = {
      lastProject: "gone",
      unfolded: { a: { blocked: true, done: false }, gone: { blocked: true, done: true } },
    };
    expect(prunePrefs(prefs, [project("a", "A")])).toEqual({
      lastProject: null,
      unfolded: { a: { blocked: true, done: false } },
    });
    const sound = { lastProject: "a", unfolded: {} };
    expect(prunePrefs(sound, [project("a", "A")])).toBe(sound);
  });
});

describe("the tab's view", () => {
  test("decodes only whole views", () => {
    expect(decodeView({ kind: "all" })).toEqual({ kind: "all" });
    expect(decodeView({ kind: "ready", projectId: "p" })).toEqual({
      kind: "ready",
      projectId: "p",
    });
    expect(decodeView({ kind: "goal", projectId: "p", goalId: "g" })).toEqual({
      kind: "goal",
      projectId: "p",
      goalId: "g",
    });
    expect(decodeView({ kind: "goal", projectId: "p" })).toBeNull();
    expect(decodeView({ kind: "ready", projectId: "" })).toBeNull();
    expect(decodeView({ kind: "board" })).toBeNull();
    expect(decodeView(undefined)).toBeNull();
  });

  test("is kept in the tab's draft and fails closed on another version", () => {
    g.sessionStorage = memory();
    expect(readView()).toEqual({ view: null });
    writeView({ kind: "goal", projectId: "p", goalId: "g" });
    expect(readView()).toEqual({ view: { kind: "goal", projectId: "p", goalId: "g" } });
    g.sessionStorage.setItem("tools.tasks.draft", JSON.stringify({ version: 99, value: {} }));
    const read = readView();
    expect(read.view).toBeNull();
    expect(read.error).toContain("Clear");
  });

  const home = project("h", "Home", [task("g")]);
  const work = project("w", "Work", [task("t")]);
  const attic = project("a", "Attic");

  test("an unknown project falls back to the last opened, then the first by name", () => {
    const projects = [home, work, attic];
    expect(resolveView({ kind: "ready", projectId: "w" }, projects, "h")).toEqual({
      kind: "ready",
      projectId: "w",
    });
    expect(resolveView({ kind: "ready", projectId: "x" }, projects, "h")).toEqual({
      kind: "ready",
      projectId: "h",
    });
    expect(resolveView({ kind: "ready", projectId: "x" }, projects, "x")).toEqual({
      kind: "ready",
      projectId: "a",
    });
    expect(resolveView(null, projects, "w")).toEqual({ kind: "ready", projectId: "w" });
    expect(resolveView(null, projects, null)).toEqual({ kind: "ready", projectId: "a" });
  });

  test("a goal not in the open project gives Ready", () => {
    const projects = [home, work];
    const goal = { kind: "goal", projectId: "h", goalId: "g" } as const;
    expect(resolveView(goal, projects, null)).toEqual(goal);
    expect(resolveView({ ...goal, goalId: "t" }, projects, null)).toEqual({
      kind: "ready",
      projectId: "h",
    });
    // The project is gone: the fallback project's Ready, never its goal.
    expect(resolveView({ ...goal, projectId: "x" }, projects, "h")).toEqual({
      kind: "ready",
      projectId: "h",
    });
  });

  test("All projects needs two projects", () => {
    expect(resolveView({ kind: "all" }, [home, work], null)).toEqual({ kind: "all" });
    expect(resolveView({ kind: "all" }, [work], "h")).toEqual({ kind: "ready", projectId: "w" });
  });
});
