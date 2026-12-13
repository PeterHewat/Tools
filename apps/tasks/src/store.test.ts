import { describe, expect, test } from "bun:test";
import { emptyProject } from "./format.js";
import {
  STORED_VERSION,
  applyChange,
  decodeRecords,
  encodeRecord,
  isReplaceable,
} from "./store.js";
import type { Project } from "./types.js";

const project = (id: string, name: string, tasks: Project["tasks"] = []): Project => ({
  id,
  name,
  tasks,
});

describe("stored records", () => {
  test("carry the format version beside the whole project", () => {
    const p = project("p", "Home");
    expect(encodeRecord(p)).toEqual({ v: STORED_VERSION, project: p });
  });

  test("decode to projects in name order", () => {
    const records = [
      project("b", "work"),
      project("a", "Home"),
      project("c", "Garden 10"),
      project("d", "Garden 9"),
    ].map(encodeRecord);
    const decoded = decodeRecords(records);
    expect(decoded.ok && decoded.projects.map((p) => p.name)).toEqual([
      "Garden 9",
      "Garden 10",
      "Home",
      "work",
    ]);
  });

  test("an empty store decodes to no projects (load then makes the first one)", () => {
    expect(decodeRecords([])).toEqual({ ok: true, projects: [] });
    expect(emptyProject("x")).toEqual({ id: "x", name: "My tasks", tasks: [] });
  });

  test("an import replaces the first project only while it is still untouched", () => {
    expect(isReplaceable(encodeRecord(emptyProject("t")))).toBe(true);
    // Deleted in another tab meanwhile: nothing to lose.
    expect(isReplaceable(undefined)).toBe(true);
    const task = { id: "a", title: "A", note: "", doneAt: null, after: [], tags: [] };
    expect(isReplaceable(encodeRecord(project("t", "My tasks", [task])))).toBe(false);
    expect(isReplaceable(encodeRecord(project("t", "Home")))).toBe(false);
    expect(isReplaceable({ v: 99, project: emptyProject("t") })).toBe(false);
  });

  test("fail closed on another version or an unsound project, keeping the records as they are", () => {
    const records: unknown[] = [
      encodeRecord(project("a", "Home")),
      { v: STORED_VERSION + 1, project: project("b", "Later") },
      "junk",
      encodeRecord(
        project("c", "Loop", [
          { id: "x", title: "X", note: "", doneAt: null, after: ["x"], tags: [] },
        ])
      ),
    ];
    const decoded = decodeRecords(records);
    expect(decoded.ok).toBe(false);
    if (decoded.ok) return;
    expect(decoded.records).toEqual(records);
    expect(decoded.problems).toEqual([
      `Stored record 2 has format version ${STORED_VERSION + 1}; this version of the app reads ${STORED_VERSION}.`,
      `Stored record 3 has format version (none); this version of the app reads ${STORED_VERSION}.`,
      "Project “Loop”: “X” comes after itself.",
    ]);
  });
});

describe("applyChange", () => {
  const stored = project("p", "Home");
  test("runs the change on the project as stored", () => {
    const seen: Project[] = [];
    const result = applyChange(encodeRecord(stored), (p) => {
      seen.push(p);
      return { ...p, name: "Work" };
    });
    expect(seen).toEqual([stored]);
    expect(result).toEqual({ before: stored, after: { ...stored, name: "Work" } });
  });

  test("saves nothing for a project not stored, or no change", () => {
    expect(applyChange(undefined, (p) => p)).toBeNull();
    expect(applyChange(encodeRecord(stored), () => null)).toBeNull();
    expect(applyChange(encodeRecord(stored), (p) => p)).toBeNull();
  });

  test("throws on a record this version cannot read", () => {
    expect(() => applyChange({ v: STORED_VERSION + 1, project: stored }, (p) => p)).toThrow();
  });
});
