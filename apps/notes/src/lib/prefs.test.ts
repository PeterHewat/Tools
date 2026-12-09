import { describe, expect, test } from "bun:test";
import { type Prefs, readPrefs } from "./prefs.js";

const defaults: Prefs = {
  sort: "changed",
  view: "split",
  phoneView: "edit",
  list: true,
  images: false,
  lastNote: null,
  lastExport: null,
};

describe("readPrefs", () => {
  test("null and broken JSON give defaults", () => {
    expect(readPrefs(null)).toEqual(defaults);
    expect(readPrefs("{")).toEqual(defaults);
    expect(readPrefs("[]")).toEqual(defaults);
  });
  test("field by field", () => {
    const p = readPrefs(
      '{"sort":"bogus","view":"preview","list":"yes","images":true,"lastExport":"2026-13-99"}'
    );
    expect(p).toEqual({ ...defaults, view: "preview", images: true });
  });
  test("valid values are kept", () => {
    const p = readPrefs(
      '{"sort":"title","phoneView":"preview","list":false,"lastNote":"n1","lastExport":"2026-12-09"}'
    );
    expect(p).toEqual({
      ...defaults,
      sort: "title",
      phoneView: "preview",
      list: false,
      lastNote: "n1",
      lastExport: "2026-12-09",
    });
  });
  test("a date must be written in full", () => {
    expect(readPrefs('{"lastExport":"2026/12/9"}').lastExport).toBeNull();
  });
});
