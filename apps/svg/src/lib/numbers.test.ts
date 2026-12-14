import { expect, test } from "bun:test";
import { numbersIn, pathTokens } from "./numbers.js";
import { importSvgFile } from "./svg-import.js";
import { formatExportSvg } from "./svg-export.js";
import { createRect } from "./model.js";
import { parseTransform } from "./transform.js";
import type { SceneElement } from "./types.js";

test("numbers run together wherever a sign or a dot starts the next", () => {
  expect(numbersIn("50-5 .5.5,1e-2+3")).toEqual([50, -5, 0.5, 0.5, 0.01, 3]);
  expect(numbersIn(null)).toEqual([]);
  expect(numbersIn("none")).toEqual([]);
});

test("an arc's flags are one digit each, however tightly written", () => {
  expect(pathTokens("M0 0a5 5 0 0110 10")).toEqual([..."M 0 0 a 5 5 0 0 1 10 10".split(" ")]);
  expect(pathTokens("A5,5,0,1,0,10-3 5 5 0 10.5.5")).toEqual([
    ..."A 5 5 0 1 0 10 -3 5 5 0 1 0 .5 .5".split(" "),
  ]);
  expect(pathTokens("M1?2")).toEqual(["M", "1", "2"]);
});

test("an optimised file draws what its spaced-out form does", () => {
  const import_ = (body: string) =>
    importSvgFile(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`
    ).elements.map(({ id: _, name: __, ...rest }) => rest);
  expect(import_('<path d="M0 0a5 5 0 0110 10"/>')).toEqual(
    import_('<path d="M 0 0 a 5 5 0 0 1 10 10"/>')
  );
  expect(import_('<polygon points="0,0 20-5 20,20"/>')).toEqual(
    import_('<polygon points="0,0 20,-5 20,20"/>')
  );
  expect(parseTransform("translate(50-5)")).toEqual([1, 0, 0, 1, 50, -5]);
  expect(parseTransform("matrix(0 1-1 0 5.5.5)")).toEqual([0, 1, -1, 0, 5.5, 0.5]);
});

test("a turned rect of an odd size stays where it is, however often its source is read back", () => {
  const el = Object.assign(createRect(10, 20, 15, 25), { rotation: 37 });
  const exported = (elements: SceneElement[]) =>
    formatExportSvg({ artboard: { width: 64, height: 64 }, elements }, true);
  const first = exported([el]);
  expect(first).toContain('transform="rotate(37 17.5 32.5)"');
  let svg = first;
  for (let i = 0; i < 10; i++) svg = exported(importSvgFile(svg, { keepIds: true }).elements);
  expect(svg).toBe(first);
});
