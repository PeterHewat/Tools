import { describe, expect, test } from "bun:test";
import { parsePrefs, readPrefs, writePrefs, DEFAULT_PREFS } from "./prefs.js";

describe("parsePrefs", () => {
  test("nothing stored gives the defaults: Automatic, fold, wrap, JavaScript paths", () => {
    expect(parsePrefs(undefined)).toEqual({
      view: null,
      foldUnchanged: true,
      wrap: true,
      pathStyle: "js",
    });
    expect(parsePrefs(undefined)).toEqual(DEFAULT_PREFS);
  });

  test("each field is read on its own; wrong types and unknown values fall back", () => {
    expect(parsePrefs({ view: "unified", foldUnchanged: false, wrap: 0, pathStyle: "x" })).toEqual({
      view: "unified",
      foldUnchanged: false,
      wrap: true,
      pathStyle: "js",
    });
    expect(parsePrefs({ view: "sideways", pathStyle: "pointer", extra: 1 })).toEqual({
      view: null,
      foldUnchanged: true,
      wrap: true,
      pathStyle: "pointer",
    });
    expect(parsePrefs("nonsense")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs([1, 2])).toEqual(DEFAULT_PREFS);
  });

  test("written and read back; Automatic is no view at all", () => {
    writePrefs({ ...DEFAULT_PREFS, view: "split", wrap: false });
    expect(readPrefs()).toEqual({ ...DEFAULT_PREFS, view: "split", wrap: false });
    writePrefs(DEFAULT_PREFS);
    expect(JSON.parse(localStorage.getItem("tools.diff.prefs")!)).not.toHaveProperty("view");
  });
});
