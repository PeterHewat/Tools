import { describe, expect, test } from "bun:test";
import { createDocument, readProject, serializeProject, cleanElement } from "./project-file.js";
import { createPath, createPoint, createRect, createImage, createText } from "./model.js";
import { formatExportSvg } from "./svg-export.js";

const project = () =>
  serializeProject({ ...createDocument(), elements: [createRect(0, 0, 20, 10)] });

describe("project structural validation", () => {
  test("missing path geometry is refused even beside a usable shape", () => {
    const raw = { ...project(), elements: [...project().elements, { id: "path-a", type: "path" }] };
    expect(() => readProject(raw)).toThrow(/damaged/);
    expect(cleanElement(raw.elements[1])).toBeNull();
  });

  test("valid version-1 geometry survives reading and export", () => {
    const raw = project();
    raw.elements.push(
      createPath([createPoint(0, 0), createPoint(5, 5)], false),
      createText(1, 2, "hi")
    );
    const opened = readProject(raw);
    expect(opened.elements).toEqual(raw.elements);
    expect(formatExportSvg(opened)).toBe(formatExportSvg(raw));
  });

  test.each([{ x: "1" }, { dash: [1, -2] }, { name: {} }, { hidden: "false" }])(
    "refuses invalid shape fields %j",
    (patch) => {
      const raw = project();
      Object.assign(raw.elements[0], patch);
      expect(() => readProject(raw)).toThrow(/damaged/);
    }
  );

  test.each([
    { points: [null] },
    { points: [{ x: 0, y: 1 }] },
    { points: [{ ...createPoint(0, 0), hIn: { x: NaN, y: 0 } }] },
    { subpaths: [0] },
    { subpaths: [1, 1] },
    { subpaths: [0.5] },
    { subpaths: [2] },
    { closed: "false" },
  ])("refuses invalid anchors and subpaths %j", (patch) => {
    const raw = project();
    raw.elements = [Object.assign(createPath([createPoint(0, 0), createPoint(2, 2)]), patch)];
    expect(() => readProject(raw)).toThrow(/damaged/);
  });

  test.each([
    { grid: { step: 0, visible: true, snap: false } },
    { grid: { step: 1, visible: "true", snap: false } },
    { guides: { x: [NaN], y: [] } },
    { guides: { x: [], y: {} } },
    { groupNames: [] },
    { groupNames: { "group-a": 123 } },
    { groupHues: { "group-a": Infinity } },
    { version: 1.5 },
  ])("refuses invalid document fields %j", (patch) => {
    expect(() => readProject({ ...project(), ...patch })).toThrow();
  });

  test("duplicate identities are refused", () => {
    const raw = project();
    raw.elements.push(structuredClone(raw.elements[0]));
    expect(() => readProject(raw)).toThrow(/damaged/);
  });

  // Earlier versions stored these, then would not open the drawing holding them.
  test.each([
    [{ width: -1 }, { width: 0 }],
    [{ height: NaN }, { height: 0 }],
    [{ y: Infinity }, { y: 0 }],
    [{ x: null }, { x: 0 }],
  ])("a bad number in a shape is put right, and the document opens: %j", (patch, expected) => {
    const raw = project();
    Object.assign(raw.elements[0], patch);
    expect(readProject(raw).elements[0]).toMatchObject(expected);
  });

  test("so are a text's size and anchor, a rotation and an image's numbers", () => {
    const raw = project();
    const text = { ...createText(1, 2, "hi"), fontSize: 0, anchor: "inherit", rotation: NaN };
    raw.elements.push(text as unknown as (typeof raw.elements)[0]);
    raw.images = [
      {
        ...createImage("data:image/heic;base64,AAAA", "a.heic"),
        x: NaN,
        scaleX: NaN,
        naturalWidth: 0,
        naturalHeight: 0,
      },
    ];
    const opened = readProject(raw);
    expect(opened.elements[1]).toMatchObject({ fontSize: 48, anchor: "start" });
    expect(opened.elements[1].rotation ?? 0).toBe(0);
    expect(opened.images[0]).toMatchObject({ x: 0, scaleX: 1 });
    expect(opened.images[0].naturalWidth).toBeUndefined();
  });
});
