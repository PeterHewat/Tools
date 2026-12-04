import { describe, expect, test } from "bun:test";
import {
  exportFile,
  FILE_VERSION,
  freeName,
  isUntouchedFirst,
  parseImport,
  storedDump,
} from "./transfer.js";
import type { Project, Task } from "./types.js";

const task = (id: string, after: string[] = [], doneAt: number | null = null): Task => ({
  id,
  title: id,
  note: "",
  doneAt,
  after,
  tags: [],
});
const project = (id: string, name: string, tasks: Task[] = []): Project => ({ id, name, tasks });

/** IDs n1, n2, … in the order they are asked for. */
function counter() {
  let n = 0;
  return () => `n${++n}`;
}

const file = (projects: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: "tools-tasks",
    version: FILE_VERSION,
    exported: "x",
    projects,
    ...extra,
  });

describe("export", () => {
  test("carries the format, version and every project, named by the local date", () => {
    const projects = [project("p", "Home", [task("A"), task("B", ["A"], 5)])];
    const now = new Date(2026, 11, 2, 23, 30);
    const out = exportFile(projects, now);
    expect(out.filename).toBe("tasks-2026-12-02.json");
    const parsed = JSON.parse(out.text);
    expect(parsed).toEqual({
      format: "tools-tasks",
      version: FILE_VERSION,
      exported: now.toISOString(),
      projects,
    });
  });

  test("round-trips through import, with new IDs and links following them", () => {
    const projects = [project("p", "Home", [task("A"), task("B", ["A"], 5)])];
    const result = parseImport(exportFile(projects, new Date()).text, [], counter());
    expect(result).toEqual({
      ok: true,
      replace: null,
      projects: [
        project("n3", "Home", [
          { ...task("A"), id: "n1" },
          { ...task("B", ["n1"], 5), id: "n2" },
        ]),
      ],
    });
  });

  test("the stored dump keeps records as they are", () => {
    const records = [{ v: 9, odd: true }];
    const out = storedDump(records, new Date(2026, 0, 5));
    expect(out.filename).toBe("tasks-stored-2026-01-05.json");
    expect(JSON.parse(out.text)).toEqual(records);
  });
});

describe("import checks the whole file first", () => {
  const problems = (text: string) => {
    const r = parseImport(text, [], counter());
    return r.ok ? [] : r.problems;
  };

  test("not JSON, not an export, or another version", () => {
    expect(problems("{")).toEqual(["The file is not JSON."]);
    expect(problems("[]")).toEqual(["The file is not a Tasks export."]);
    expect(problems(JSON.stringify({ format: "svg", version: 1 }))).toEqual([
      "The file is not a Tasks export.",
    ]);
    expect(problems(file([], { version: FILE_VERSION + 1 }))[0]).toContain("newer version");
    expect(problems(file([], { version: "1" }))[0]).toContain("not one this version");
    expect(problems(file({}))).toEqual(["The file has no list of projects."]);
    expect(problems(file([]))).toEqual(["The file holds no projects."]);
  });

  test("names every problem by project and task, across projects", () => {
    const found = problems(
      file([
        { id: "p", name: "Home", tasks: [{ ...task("A"), doneAt: "yes" }, { title: "B" }] },
        "nope",
        { id: "q", name: "", tasks: [] },
        project("r", "Garden", [task("X", ["Y"]), task("Y", ["X"])]),
        project("s", "Shed", [task("M", ["A"])]),
      ])
    );
    expect(found).toEqual([
      "Project “Home”: Task “A” has a done time that is not a time.",
      "Project “Home”: Task “B” has no ID.",
      "Project “Home”: Task “B” has no note text.",
      "Project “Home”: Task “B” has a done time that is not a time.",
      "Project “Home”: Task “B” has links that are not a list of task IDs.",
      "Project “Home”: Task “B” has no tags.",
      "Project 2 is not a project.",
      "Project 3: It has no name.",
      "Project “Garden”: “X” is above “Y”, which it comes after.",
      "Project “Garden”: “X”, “Y” wait on each other in a loop.",
      // A link into another project is a missing task within this one.
      "Project “Shed”: “M” comes after a task that is missing.",
    ]);
  });

  test("adds nothing when any project is wrong", () => {
    const r = parseImport(
      file([project("p", "Fine"), project("q", "Broken", [task("A", ["A"])])]),
      [],
      counter()
    );
    expect(r.ok).toBe(false);
  });

  test("ignores unknown fields and trims names and titles", () => {
    const r = parseImport(
      file([{ id: "p", name: " Home ", extra: 1, tasks: [{ ...task("A"), title: " A ", x: 2 }] }]),
      [],
      counter()
    );
    expect(r).toEqual({
      ok: true,
      replace: null,
      projects: [project("n2", "Home", [{ ...task("A"), id: "n1" }])],
    });
  });
});

describe("names", () => {
  test("take the first free number", () => {
    expect(freeName("Home", new Set())).toBe("Home");
    expect(freeName("Home", new Set(["Home"]))).toBe("Home (2)");
    expect(freeName("Home", new Set(["Home", "Home (2)"]))).toBe("Home (3)");
    expect(freeName("Home (2)", new Set(["Home", "Home (2)"]))).toBe("Home (3)");
    expect(freeName("Home", new Set(["Home", "Home (3)"]))).toBe("Home (2)");
  });

  test("are freed against existing projects and among the imported ones", () => {
    const existing = [project("e", "Home"), project("f", "Work")];
    const r = parseImport(
      file([project("a", "Home"), project("b", "Home"), project("c", "Garden")]),
      existing,
      counter()
    );
    expect(r.ok && r.projects.map((p) => p.name)).toEqual(["Home (2)", "Home (3)", "Garden"]);
    expect(r.ok && r.replace).toBe(null);
  });

  test("importing the same file twice gives two copies", () => {
    const text = file([project("a", "Home", [task("A")])]);
    const ids = counter();
    const first = parseImport(text, [project("x", "Work")], ids);
    if (!first.ok) throw new Error("expected ok");
    const second = parseImport(text, [project("x", "Work"), ...first.projects], ids);
    if (!second.ok) throw new Error("expected ok");
    expect(second.projects[0].name).toBe("Home (2)");
    expect(second.projects[0].id).not.toBe(first.projects[0].id);
    expect(second.projects[0].tasks[0].id).not.toBe(first.projects[0].tasks[0].id);
  });
});

describe("the first visit's project", () => {
  test("is replaced while it is the only one, named Tasks and empty", () => {
    const fresh = [project("t", "Tasks")];
    expect(isUntouchedFirst(fresh)).toBe(true);
    const r = parseImport(file([project("a", "Tasks")]), fresh, counter());
    // Its name is free again, so the imported "Tasks" keeps its own.
    expect(r).toEqual({ ok: true, replace: "t", projects: [project("n1", "Tasks")] });
  });

  test("is kept once it has a task, another name, or company", () => {
    expect(isUntouchedFirst([project("t", "Tasks", [task("A")])])).toBe(false);
    expect(isUntouchedFirst([project("t", "Home")])).toBe(false);
    expect(isUntouchedFirst([project("t", "Tasks"), project("u", "Home")])).toBe(false);
    const r = parseImport(
      file([project("a", "Tasks")]),
      [project("t", "Tasks", [task("A")])],
      counter()
    );
    expect(r.ok && r.replace).toBe(null);
    expect(r.ok && r.projects[0].name).toBe("Tasks (2)");
  });
});
