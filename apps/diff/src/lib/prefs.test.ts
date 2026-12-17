import { describe, expect, test } from "bun:test";
import { parsePrefs, readPrefs, writePrefs, DEFAULT_PREFS } from "./prefs.js";

describe("parsePrefs", () => {
  test("nothing stored gives the defaults: Automatic, fold, wrap, JavaScript paths, no ignoring", () => {
    expect(parsePrefs(undefined)).toEqual({
      view: null,
      foldUnchanged: true,
      wrap: true,
      pathStyle: "js",
      ignore: { lineEndings: false, trailing: false, amount: false },
    });
    expect(parsePrefs(undefined)).toEqual(DEFAULT_PREFS);
  });

  test("each field is read on its own; wrong types and unknown values fall back", () => {
    expect(parsePrefs({ view: "unified", foldUnchanged: false, wrap: 0, pathStyle: "x" })).toEqual({
      ...DEFAULT_PREFS,
      view: "unified",
      foldUnchanged: false,
    });
    expect(parsePrefs({ view: "sideways", pathStyle: "pointer", extra: 1 })).toEqual({
      ...DEFAULT_PREFS,
      pathStyle: "pointer",
    });
    // Settings stored before Ignore existed read as nothing ignored; each switch on its own.
    expect(parsePrefs({ wrap: false }).ignore).toEqual(DEFAULT_PREFS.ignore);
    expect(parsePrefs({ ignore: { lineEndings: true, trailing: "yes", x: 1 } }).ignore).toEqual({
      lineEndings: true,
      trailing: false,
      amount: false,
    });
    expect(parsePrefs({ ignore: [true] }).ignore).toEqual(DEFAULT_PREFS.ignore);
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
