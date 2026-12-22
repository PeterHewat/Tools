import { describe, expect, test } from "bun:test";
import { decodePrefs, type Prefs } from "./prefs.js";

const defaults: Prefs = {
  sort: "changed",
  view: "split",
  phoneView: "edit",
  list: true,
  images: false,
  lastNote: null,
  lastExport: null,
};

describe("decodePrefs", () => {
  test("anything that is not settings gives defaults", () => {
    expect(decodePrefs(undefined)).toEqual(defaults);
    expect(decodePrefs(null)).toEqual(defaults);
    expect(decodePrefs([])).toEqual(defaults);
  });
  test("field by field", () => {
    const p = decodePrefs({
      sort: "bogus",
      view: "preview",
      list: "yes",
      images: true,
      lastExport: "2026-13-99",
    });
    expect(p).toEqual({ ...defaults, view: "preview", images: true });
  });
  test("valid values are kept", () => {
    const p = decodePrefs({
      sort: "title",
      phoneView: "preview",
      list: false,
      lastNote: "n1",
      lastExport: "2026-12-09",
    });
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
    expect(decodePrefs({ lastExport: "2026/12/9" }).lastExport).toBeNull();
  });
});
