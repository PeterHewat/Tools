import { describe, expect, test } from "bun:test";
import { elementIdFromSvgId, groupIdFromSvgId, sanitizeName } from "./svg-names.js";
import {
  cleanElement,
  createDocument,
  isInert,
  readProject,
  serializeProject,
} from "./project-file.js";
import { coordinateFormat, elementToSvgMarkup, formatExportSvg } from "./svg-export.js";
import { importSvgFile } from "./svg-import.js";
import {
  createEllipse,
  createLine,
  createPath,
  createPolygon,
  createPolyline,
  createImage,
  createRect,
  createText,
} from "./model.js";
import { createInitialState } from "./state.js";
import { MAX_ARTBOARD, type Anchor, type SceneElement } from "./types.js";

const anchor = (x: number, y: number, hIn: Anchor["hIn"] = null, hOut: Anchor["hOut"] = null) =>
  ({ x, y, smooth: !!(hIn || hOut), hIn, hOut }) as Anchor;

/** One of every supported element, including the awkward styling cases. */
function sampleElements(): SceneElement[] {
  return [
    createRect(10.4, 20.6, 100, 50),
    Object.assign(createRect(0, 0, 80, 40), { rx: 8 }),
    Object.assign(createRect(0, 0, 80, 40), { rx: 8, ry: 4 }),
    createEllipse(5, 5, 3, 2),
    createLine(0, 0, 10, 10),
    createPolyline([
      { x: 0, y: 0 },
      { x: 1.6, y: 2.4 },
    ]),
    createPolygon([
      { x: 0, y: 0 },
      { x: 1, y: 2 },
      { x: 3, y: 0 },
    ]),
    createText(4, 9, 'a & b <c> "d"'),
    Object.assign(createLine(0, 0, 5, 5), { strokeWidth: 0 }),
    Object.assign(createRect(0, 0, 9, 9), {
      fillEnabled: true,
      fill: "#ff0000",
      fillOpacity: 0.5,
      strokeOpacity: 0.25,
    }),
    Object.assign(createRect(0, 0, 9, 9), {
      fillEnabled: true,
      fillType: "linear" as const,
      fillFrom: { x: 0.5, y: 0 },
      fillTo: { x: 0.5, y: 1 },
    }),
    Object.assign(createRect(0, 0, 9, 9), {
      fillEnabled: true,
      fillType: "radial" as const,
    }),
    Object.assign(createLine(0, 0, 9, 9), { markerEnd: "arrow" as const }),
    Object.assign(createPath([anchor(20, 48), anchor(56, 48)], false), {
      strokeWidth: 6,
      strokeType: "linear" as const,
      strokeFrom: { x: -0.2, y: 0 },
      strokeTo: { x: 2.1, y: 0 },
    }),
    Object.assign(createRect(10, 10, 40, 20), {
      rotation: 30,
      strokeType: "radial" as const,
      strokeFrom: { x: 0.5, y: 0.5 },
      strokeTo: { x: 1, y: 0.5 },
    }),
    Object.assign(createPath([anchor(0, 0, null, { x: 0, y: 50 }), anchor(100, 0)], false), {
      name: "curve",
    }),
  ];
}

function doc(elements: SceneElement[]) {
  return { artboard: { width: 1000, height: 1000 }, elements };
}

const OPAQUE_BLUE = { color: "#3355ff", opacity: 1 };

/** A small SVG document around `body`, with `defs` when given, for the import tests. */
const svg = (body: string, defs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>`;

describe("export markup", () => {
  test("coordinates are rounded but style values are not", () => {
    const markup = elementToSvgMarkup(
      Object.assign(createRect(10.4, 20.6, 100, 50), { strokeWidth: 1.5 }),
      Math.round,
      "ID"
    );
    expect(markup).toContain('x="10"');
    expect(markup).toContain('y="21"');
    expect(markup).toContain('stroke-width="1.5"');
  });

  test("the id is the first attribute so the editor can find it", () => {
    expect(
      elementToSvgMarkup(createRect(0, 0, 1, 1), Math.round, "ID").startsWith('<rect id="ID"')
    ).toBe(true);
  });

  test("text content and attributes are escaped", () => {
    const markup = elementToSvgMarkup(createText(0, 0, "a & b <c>"), Math.round, "ID");
    expect(markup).toContain("a &amp; b &lt;c&gt;");
    expect(markup).not.toMatch(/>a & b/);
  });

  test("an unknown element yields nothing rather than broken markup", () => {
    expect(elementToSvgMarkup({ type: "spline" } as unknown as SceneElement, Math.round)).toBe("");
  });
});

describe("export document", () => {
  test("the root carries the artboard as viewBox and size", () => {
    const svg = formatExportSvg(doc([]), true);
    expect(svg).toContain('viewBox="0 0 1000 1000"');
    expect(svg).toContain('width="1000"');
  });

  test("grouped elements are wrapped in one <g> carrying the group id", () => {
    const a = Object.assign(createRect(0, 0, 1, 1), { groups: ["group-abc"] });
    const b = Object.assign(createRect(2, 2, 1, 1), { groups: ["group-abc"] });
    const svg = formatExportSvg(doc([a, b]), true);
    expect(svg.match(/<g id="group-abc">/g)).toHaveLength(1);
    expect(svg.match(/<\/g>/g)).toHaveLength(1);
  });

  test("a line with no stroke has no markers either", () => {
    const line = Object.assign(createLine(0, 0, 9, 9), {
      markerEnd: "arrow" as const,
      strokeWidth: 0,
    });
    const svg = formatExportSvg({ artboard: { width: 10, height: 10 }, elements: [line] }, true);
    expect(svg).not.toContain("marker");
  });

  test("gradients and markers are emitted into defs", () => {
    const grad = Object.assign(createRect(0, 0, 9, 9), {
      fillEnabled: true,
      fillType: "linear" as const,
    });
    const svg = formatExportSvg(doc([grad]), true);
    expect(svg).toContain("<defs>");
    expect(svg).toContain(`<linearGradient id="grad-${grad.id}"`);
  });

  test("no defs block is emitted when nothing needs one", () => {
    expect(formatExportSvg(doc([createRect(0, 0, 1, 1)]), true)).not.toContain("<defs>");
  });

  test("a custom name rides along in the exported id", () => {
    const el = Object.assign(createRect(0, 0, 1, 1), { name: "my shape" });
    expect(formatExportSvg(doc([el]), true)).toContain(`id="${el.id}_my_shape"`);
  });
});

describe("background", () => {
  test("a transparent document exports no background rect at all", () => {
    const svg = formatExportSvg({ ...doc([]), background: { color: "#ffffff", opacity: 0 } }, true);
    expect(svg).not.toContain('id="background"');
  });

  test("a chosen colour is the first thing in the file, at the artboard size", () => {
    const shape = createRect(0, 0, 9, 9);
    const svg = formatExportSvg({ ...doc([shape]), background: OPAQUE_BLUE }, true);
    expect(svg).toContain('<rect id="background" width="1000" height="1000" fill="#3355ff"/>');
    expect(svg.indexOf('id="background"')).toBeLessThan(svg.indexOf(shape.id));
  });

  test("a partly transparent background carries its alpha", () => {
    const svg = formatExportSvg(
      { ...doc([]), background: { color: "#000000", opacity: 0.5 } },
      true
    );
    expect(svg).toContain('fill="#000000" fill-opacity="0.5"');
  });

  test("the background comes back on import, and is not mistaken for a shape", () => {
    const svg = formatExportSvg(
      { ...doc([createRect(0, 0, 9, 9)]), background: OPAQUE_BLUE },
      true
    );
    const back = importSvgFile(svg, { keepIds: true });
    expect(back.background).toEqual(OPAQUE_BLUE);
    expect(back.elements).toHaveLength(1);
  });

  test("a file without one imports as no background", () => {
    expect(importSvgFile(formatExportSvg(doc([]), true)).background).toBeNull();
  });

  test("export -> import -> export is stable with a background", () => {
    const first = formatExportSvg({ ...doc(sampleElements()), background: OPAQUE_BLUE }, true);
    const back = importSvgFile(first, { keepIds: true });
    const second = formatExportSvg(
      {
        artboard: back.artboard ?? { width: 1000, height: 1000 },
        background: back.background,
        elements: back.elements,
      },
      true
    );
    expect(second).toBe(first);
  });
});

describe("round trip", () => {
  // The live SVG editor re-imports its own output on every keystroke pause, so any instability
  // here would make shapes drift or duplicate as the user types.
  test("export -> import -> export is byte-for-byte stable", () => {
    const first = formatExportSvg(doc(sampleElements()), true);
    const back = importSvgFile(first, { keepIds: true });
    const second = formatExportSvg(
      { artboard: back.artboard ?? { width: 1000, height: 1000 }, elements: back.elements },
      true
    );
    expect(second).toBe(first);
  });

  test("a closed two-point path comes back closed, and stable", () => {
    const lens = createPath(
      [
        { x: 0, y: 0, smooth: false, hIn: null, hOut: null },
        { x: 30, y: 0, smooth: false, hIn: null, hOut: null },
      ],
      true
    );
    const first = formatExportSvg(doc([lens]), true);
    const back = importSvgFile(first, { keepIds: true });
    const el = back.elements[0]!;
    expect(el.type === "path" && el.closed).toBe(true);
    const second = formatExportSvg({ artboard: back.artboard!, elements: back.elements }, true);
    expect(second).toBe(first);
  });

  test("keepIds preserves every element id", () => {
    const elements = sampleElements();
    const back = importSvgFile(formatExportSvg(doc(elements), true), { keepIds: true });
    expect(back.elements.map((e) => e.id).sort()).toEqual(elements.map((e) => e.id).sort());
  });

  test("without keepIds every element gets a fresh id", () => {
    const elements = sampleElements();
    const back = importSvgFile(formatExportSvg(doc(elements), true));
    const original = new Set(elements.map((e) => e.id));
    expect(back.elements.every((e) => !original.has(e.id))).toBe(true);
  });

  test("custom names survive the trip, with spaces carried as underscores", () => {
    // An id cannot hold a space, so a name round-tripped through a file comes back underscored.
    // In the live SVG editor the original element is kept whenever its markup is unchanged,
    // so the spaced name survives there; this is the file round trip.
    const el = Object.assign(createRect(0, 0, 10, 10), { name: "my shape" });
    const back = importSvgFile(formatExportSvg(doc([el]), true), { keepIds: true });
    expect(back.elements[0]!.name).toBe("my_shape");
  });

  test("a name without spaces round-trips exactly", () => {
    const el = Object.assign(createRect(0, 0, 10, 10), { name: "outline" });
    const back = importSvgFile(formatExportSvg(doc([el]), true), { keepIds: true });
    expect(back.elements[0]!.name).toBe("outline");
  });

  test("a closed path of two curved anchors keeps both curves (a heart)", () => {
    // Dragging one end of a three-anchor curve onto the other leaves two anchors and two
    // curves; the curve back to the start must be drawn, and must survive the trip.
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">' +
      '<path d="M 176 224 C 128 160 112 256 160 288 C 208 256 224 160 176 224 Z"/></svg>';
    const [heart] = importSvgFile(svg).elements;
    expect(heart?.type === "path" && heart.points).toHaveLength(2);
    const first = formatExportSvg(doc([heart!]), true);
    expect(first.match(/ C /g)).toHaveLength(2);
    const back = importSvgFile(first, { keepIds: true });
    expect(formatExportSvg(doc(back.elements), true)).toBe(first);
  });

  test("a viewBox that does not start at 0,0 moves its drawing to the artboard's origin", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="100 50 200 80">' +
      '<rect x="110" y="60" width="20" height="10"/></svg>';
    const { artboard, elements } = importSvgFile(svg);
    expect(artboard).toEqual({ width: 200, height: 80 });
    expect(elements[0]).toMatchObject({ type: "rect", x: 10, y: 10, width: 20, height: 10 });
  });

  test("the size comes from plain numbers only, and is held to the largest artboard", () => {
    const open = (attrs: string) =>
      importSvgFile(
        `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect width="1" height="1"/></svg>`
      ).artboard;
    expect(open('width="100%" height="100%"')).toBeNull();
    expect(open('width="64px" height="32"')).toEqual({ width: 64, height: 32 });
    expect(open('viewBox="0 0 0 10" width="5" height="5"')).toEqual({ width: 5, height: 5 });
    expect(open('viewBox="0 0 100000 10"')).toEqual({ width: MAX_ARTBOARD, height: 10 });
  });

  test("a closing curve does not come back as an extra anchor on top of the first", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
      '<path d="M 10 10 C 40 0 60 0 90 10 L 50 90 C 20 80 0 40 10 10 Z"/></svg>';
    const [shape] = importSvgFile(svg).elements;
    expect(shape?.type === "path" && shape.points).toHaveLength(3);
  });

  test("a group's name rides along in its id, and comes back as its name", () => {
    const a = Object.assign(createRect(0, 0, 1, 1), { groups: ["group-57cc1c37"] });
    const b = Object.assign(createRect(2, 2, 1, 1), { groups: ["group-57cc1c37"] });
    const first = formatExportSvg(
      { ...doc([a, b]), groupNames: { "group-57cc1c37": "top view" } },
      true
    );
    expect(first).toContain('<g id="group-57cc1c37_top_view">');
    const back = importSvgFile(first, { keepIds: true });
    expect(back.elements[0]!.groups).toEqual(["group-57cc1c37"]);
    expect(back.groupNames).toEqual({ "group-57cc1c37": "top_view" });
    const second = formatExportSvg({ ...doc(back.elements), groupNames: back.groupNames }, true);
    expect(second).toBe(first);
  });

  test("the group id is read back out of a named <g id>", () => {
    expect(groupIdFromSvgId("group-79acbec9_2222")).toBe("group-79acbec9");
    expect(groupIdFromSvgId("group-79acbec9")).toBe("group-79acbec9");
    expect(groupIdFromSvgId("wheels")).toBeNull();
  });

  test("a foreign <g id> becomes the group's name", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><g id="wheels">' +
      '<rect width="1" height="1"/><rect x="2" width="1" height="1"/></g></svg>';
    const back = importSvgFile(svg);
    const gid = back.elements[0]!.groups![0]!;
    expect(gid).toMatch(/^group-/);
    expect(back.groupNames).toEqual({ [gid]: "wheels" });
  });

  test("a hidden shape exports as display none and comes back hidden", () => {
    const el = Object.assign(createRect(0, 0, 10, 10), { hidden: true });
    const first = formatExportSvg(doc([el]), true);
    expect(first).toContain('display="none"');
    const back = importSvgFile(first, { keepIds: true });
    expect(back.elements[0]!.hidden).toBe(true);
    expect(formatExportSvg(doc(back.elements), true)).toBe(first);
  });

  test("a saved project keeps the names of groups that still exist, and only those", () => {
    const a = Object.assign(createRect(0, 0, 1, 1), { groups: ["group-aaaa"] });
    const b = Object.assign(createRect(2, 2, 1, 1), { groups: ["group-aaaa"] });
    const saved = serializeProject({
      ...createInitialState(),
      elements: [a, b],
      groupNames: { "group-aaaa": "side view", "group-gone": "old" },
    });
    expect(saved.groupNames).toEqual({ "group-aaaa": "side view" });
    expect(serializeProject(createInitialState()).groupNames).toBeUndefined();
  });

  test("groups survive the trip", () => {
    const a = Object.assign(createRect(0, 0, 1, 1), { groups: ["group-abc"] });
    const b = Object.assign(createRect(2, 2, 1, 1), { groups: ["group-abc"] });
    const back = importSvgFile(formatExportSvg(doc([a, b]), true), { keepIds: true });
    expect(back.elements[0]!.groups).toEqual(["group-abc"]);
    expect(back.elements[1]!.groups).toEqual(["group-abc"]);
  });
});

describe("import", () => {
  test("invalid markup throws rather than silently dropping content", () => {
    expect(() => importSvgFile("<svg><rect width=")).toThrow();
  });

  test("markup with no svg root throws", () => {
    expect(() => importSvgFile("<html><body>hi</body></html>")).toThrow();
  });

  test("the viewBox becomes the artboard", () => {
    const r = importSvgFile('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"/>');
    expect(r.artboard).toEqual({ width: 640, height: 480 });
  });

  test("width and height are the fallback when there is no viewBox", () => {
    const r = importSvgFile('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"/>');
    expect(r.artboard).toEqual({ width: 320, height: 200 });
  });

  test("elements inside defs are skipped", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><defs><rect width="5" height="5"/></defs><circle cx="1" cy="1" r="1"/></svg>'
    );
    expect(r.elements).toHaveLength(1);
    expect(r.elements[0]).toMatchObject({ type: "ellipse", rx: 1, ry: 1 });
  });

  test("unsupported tags are dropped", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/><rect width="5" height="5"/></svg>'
    );
    expect(r.elements).toHaveLength(1);
  });

  test("an element with no fill attribute and no stroke imports with fill on", () => {
    // SVG's own default is a black fill, which is the only thing such a shape paints.
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>'
    );
    expect(r.elements[0]!.fillEnabled).toBe(true);
  });

  test("a stroked shape with no fill attribute keeps SVG's black fill", () => {
    const [el] = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" stroke="#f00"/></svg>'
    ).elements;
    expect([el!.fillEnabled, el!.fill, el!.stroke]).toEqual([true, "#000000", "#ff0000"]);
  });

  test("a line, which has no inside, gets no fill it does not name", () => {
    const [el] = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><line x2="5" y2="5" stroke="#f00"/></svg>'
    ).elements;
    expect(el!.fillEnabled).toBe(false);
  });

  test("line ends and joins a stroke leaves out are SVG's: butt and miter", () => {
    const read = (attrs: string) => {
      const [el] = importSvgFile(
        `<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 L5 5 L9 0" fill="none" ${attrs}/></svg>`
      ).elements;
      return [el!.linecap, el!.linejoin];
    };
    expect(read('stroke="#f00"')).toEqual(["butt", "miter"]);
    expect(read('stroke="#f00" stroke-linecap="round" stroke-linejoin="bevel"')).toEqual([
      "round",
      "bevel",
    ]);
    // A join the app does not have is drawn as a miter by browsers without it.
    expect(read('stroke="#f00" stroke-linejoin="arcs"')).toEqual(["butt", "miter"]);
    // With no stroke to draw, turning one on in the app starts from the app's own.
    expect(read('stroke="none"')).toEqual(["round", "round"]);
  });

  test("visibility hides a shape, and a shape inside a hidden group can show itself", () => {
    const { elements } = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1" visibility="hidden"/>' +
        '<g style="visibility:collapse"><rect width="2" height="2"/>' +
        '<rect width="3" height="3" visibility="visible"/></g></svg>'
    );
    expect(elements.map((e) => !!e.hidden)).toEqual([true, true, false]);
  });

  test("lengths with units are read in pixels, 96 to the inch", () => {
    const { artboard, elements } = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg" width="8.5in" height="25.4mm">' +
        '<rect x="1in" y="2.54cm" width="72pt" height="6pc" rx="25.4mm" stroke="#000" stroke-width="3pt"/>' +
        '<text x="5px" y="101.6Q" style="font-size:12pt">a</text></svg>'
    );
    expect(artboard).toEqual({ width: 816, height: 96 });
    const [rect, text] = elements as unknown as Record<string, number>[];
    for (const key of ["x", "y", "width", "height", "rx"]) expect(rect![key]).toBeCloseTo(96, 6);
    expect(rect!.strokeWidth).toBeCloseTo(4, 6);
    expect(text!.x).toBe(5);
    expect(text!.y).toBeCloseTo(96, 6);
    expect(text!.fontSize).toBeCloseTo(16, 6);
  });

  test("a dash pattern with units is read, not dropped", () => {
    const [el] = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><line x2="9" stroke="#000" stroke-dasharray="6px,3pt"/></svg>'
    ).elements;
    expect(el!.dash).toEqual([6, 4]);
  });

  test("percentages are of the drawing: its width, its height, or its diagonal for a radius", () => {
    const { elements, skipped } = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="100%">' +
        '<rect width="100%" height="50%"/><circle cx="50%" cy="25%" r="10%"/></svg>'
    );
    expect(elements[0]).toMatchObject({ x: 0, y: 0, width: 300, height: 200 });
    expect(elements[1]).toMatchObject({ cx: 150, cy: 100 });
    expect((elements[1] as unknown as { rx: number }).rx).toBeCloseTo(35.355, 3);
    expect(skipped).toEqual([]);
  });

  test("percentages inside a nested <svg> or a <symbol> are of its own viewBox", () => {
    const { elements } = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
        '<symbol id="s" viewBox="0 0 10 10"><rect width="100%" height="100%"/></symbol>' +
        '<use href="#s" width="50%" height="50%"/>' +
        '<svg x="50%" width="25%" height="50" viewBox="0 0 20 20"><rect width="50%" height="50%"/></svg></svg>'
    );
    // The symbol fits its 10 units into 100 by 50, evenly and centred.
    expect(elements[0]).toMatchObject({ x: 25, y: 0, width: 50, height: 50 });
    expect(elements[1]).toMatchObject({ x: 100, y: 0, width: 25, height: 25 });
  });

  test("a percentage of a drawing that has no size is reported", () => {
    const { skipped } = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100%"><rect width="100%" height="5"/></svg>'
    );
    expect(skipped).toEqual(["1 percentage of a drawing with no size of its own"]);
  });

  test("an explicitly stroked shape with fill=none imports with fill off", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" stroke="#000" fill="none"/></svg>'
    );
    expect(r.elements[0]!.fillEnabled).toBe(false);
  });

  test("rgb() and #rgb shorthand normalise to #rrggbb", () => {
    // Named colours go through the browser's own parser, so they are not asserted here.
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" stroke="#0f0" fill="rgb(0, 0, 255)"/></svg>'
    );
    expect(r.elements[0]!.stroke).toBe("#00ff00");
    expect(r.elements[0]!.fill).toBe("#0000ff");
  });

  test("an unparseable colour falls back to black rather than throwing", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" stroke="not-a-colour"/></svg>'
    );
    expect(r.elements[0]!.stroke).toBe("#000000");
  });

  test("presentation attributes inherit from an ancestor group", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><g stroke="#00ff00" stroke-width="4"><rect width="5" height="5"/><rect width="6" height="6"/></g></svg>'
    );
    expect(r.elements[0]!.stroke).toBe("#00ff00");
    expect(r.elements[0]!.strokeWidth).toBe(4);
  });

  test("style properties beat attributes on the same node", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" stroke="#ff0000" style="stroke:#0000ff"/></svg>'
    );
    expect(r.elements[0]!.stroke).toBe("#0000ff");
  });

  test("a group of one is not worth keeping", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><g id="group-x"><rect width="5" height="5"/></g></svg>'
    );
    expect(r.elements[0]!.groups).toBeUndefined();
  });

  test("a <title> names the shape", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"><title>hello</title></rect></svg>'
    );
    expect(r.elements[0]!.name).toBe("hello");
  });

  test("relative and absolute path commands agree", () => {
    const abs = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M 10 10 L 20 10 L 20 20"/></svg>'
    );
    const rel = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="m 10 10 l 10 0 l 0 10"/></svg>'
    );
    const pts = (r: typeof abs) =>
      (r.elements[0] as { points: { x: number; y: number }[] }).points.map((p) => [p.x, p.y]);
    expect(pts(rel)).toEqual(pts(abs));
  });

  test("H and V commands are understood", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M 0 0 H 10 V 10"/></svg>'
    );
    expect(
      (r.elements[0] as { points: { x: number; y: number }[] }).points.map((p) => [p.x, p.y])
    ).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
  });
});

describe("ids and names", () => {
  test("a name is sanitised into an id-safe form", () => {
    expect(sanitizeName("  my shape!  ")).toBe("my_shape");
    expect(sanitizeName("a/b\\c")).toBe("abc");
    expect(sanitizeName(undefined)).toBe("");
  });

  test("only the first underscore separates the generated id from the name", () => {
    expect(elementIdFromSvgId("a1b2c3d4_my_shape")).toBe("a1b2c3d4");
  });

  test("a bare generated id has no name half", () => {
    expect(elementIdFromSvgId("a1b2c3d4")).toBe("a1b2c3d4");
  });

  test("a foreign id is not mistaken for ours", () => {
    expect(elementIdFromSvgId("someone-elses-id")).toBeNull();
  });
});

describe("project file", () => {
  test("the serialized shape is exactly the documented set of keys", () => {
    expect(Object.keys(serializeProject(createInitialState())).sort()).toEqual([
      "artboard",
      "background",
      "elements",
      "grid",
      "images",
      "version",
    ]);
  });

  test("style defaults are not stored: each element carries its own", () => {
    expect(serializeProject(createInitialState())).not.toHaveProperty("defaults");
  });

  test("version 1 stores only document data", () => {
    const state = {
      ...createInitialState(),
      tool: "pen" as const,
      finalOnly: true,
    };
    const saved = serializeProject(state);
    expect(saved.version).toBe(1);
    expect(saved).not.toHaveProperty("tool");
    expect(saved).not.toHaveProperty("finalOnly");
  });

  test("new documents own their default data", () => {
    const first = createDocument(true);
    first.guides.x.push(50);
    first.artboard.width = 64;
    const next = createDocument();
    expect(next.guides.x).toEqual([]);
    expect(next.artboard.width).toBe(512);
    expect(next.grid.snap).toBe(false);
    expect(first.grid.snap).toBe(true);
  });

  test("a document of the current version reads back as it is, what it left out filled in", () => {
    const saved = serializeProject(createInitialState());
    expect(readProject(saved)).toEqual({
      ...saved,
      groupNames: {},
      groupHues: {},
      guides: { x: [], y: [] },
    });
  });

  test("a document from a newer version of SVG is refused, not half-read", () => {
    const saved = { ...serializeProject(createInitialState()), version: 99 };
    expect(() => readProject(saved)).toThrow(/newer version/);
  });

  test("a document with markup hidden in a colour or an id is refused", () => {
    const saved = serializeProject({
      ...createInitialState(),
      elements: [
        Object.assign(createRect(0, 0, 4, 4), { stroke: '#000"/><img src=x onerror=alert(1)>' }),
      ],
    });
    expect(() => readProject(saved)).toThrow(/damaged/);
    const badId = serializeProject({
      ...createInitialState(),
      elements: [Object.assign(createRect(0, 0, 4, 4), { id: "a<b" })],
    });
    expect(() => readProject(badId)).toThrow(/damaged/);
  });

  test("names and text may say anything: they are escaped wherever they appear", () => {
    const saved = serializeProject({
      ...createInitialState(),
      elements: [Object.assign(createRect(0, 0, 4, 4), { name: 'the "big" <box> & co' })],
      groupNames: {},
    });
    expect(readProject(saved).elements[0]!.name).toBe('the "big" <box> & co');
    expect(isInert({ groupNames: { "group-1": 'say "hi"' } })).toBe(true);
    expect(isInert({ groupNames: { 'group-"1': "x" } })).toBe(false);
  });

  test("colours and opacities are made safe to draw: no CSS or URL rides along", () => {
    const saved = serializeProject({
      ...createInitialState(),
      background: { color: "#fff;background:url(https://example.invalid/x)", opacity: 7 },
      elements: [
        Object.assign(createRect(0, 0, 4, 4), {
          stroke: "#000;position:fixed",
          fill: "url(https://example.invalid/p)",
          strokeOpacity: "1;inset:0" as unknown as number,
          fillStops: [{ offset: 0, color: "red;x:y", opacity: Number.NaN }],
        }),
      ],
    });
    const doc = readProject(saved);
    const el = doc.elements[0]!;
    expect([el.stroke, el.fill, el.strokeOpacity]).toEqual(["#000000", "#000000", 1]);
    expect(el.fillStops[0]).toMatchObject({ color: "#000000", opacity: 1 });
    expect(doc.background).toEqual({ color: "#000000", opacity: 1 });
  });

  test("a reference image must carry its pixels: a URL elsewhere is dropped", () => {
    const image = (id: string, dataUrl: string) => ({ ...createImage(dataUrl, "x.png"), id });
    const saved = serializeProject({
      ...createInitialState(),
      elements: [createRect(0, 0, 4, 4)],
      images: [
        image("img-a", "data:image/png;base64,AAAA"),
        image("img-b", "https://example.invalid/x.png"),
      ],
    });
    expect(readProject(saved).images.map((i) => i.id)).toEqual(["img-a"]);
  });

  test("a document with nothing usable left is refused", () => {
    const saved = serializeProject({
      ...createInitialState(),
      elements: [Object.assign(createRect(0, 0, 4, 4), { type: "script" as "rect" })],
    });
    expect(() => readProject(saved)).toThrow(/damaged/);
  });

  test("something that is not a document is refused", () => {
    expect(() => readProject(null)).toThrow(/not an SVG app document/);
    expect(() => readProject({ artboard: {}, grid: {} })).toThrow(/not an SVG app document/);
  });
});

describe("groups and transforms on import", () => {
  test("nested groups become a chain, outermost first", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><g id="group-out"><g id="group-in">' +
        '<rect width="5" height="5"/><rect x="9" width="5" height="5"/>' +
        '</g><rect x="20" width="5" height="5"/></g></svg>',
      { keepIds: true }
    );
    expect(r.elements[0]!.groups).toEqual(["group-out", "group-in"]);
  });

  test("a <g> whose whole content is one other <g> collapses into it", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><g id="group-out"><g id="group-in">' +
        '<rect width="5" height="5"/><rect x="9" width="5" height="5"/>' +
        "</g></g></svg>",
      { keepIds: true }
    );
    // A group carries nothing but its membership here, so a level with one child says nothing.
    expect(r.elements[0]!.groups).toEqual(["group-in"]);
  });

  test("nested groups survive a round trip", () => {
    const a = Object.assign(createRect(0, 0, 1, 1), { groups: ["group-out", "group-in"] });
    const b = Object.assign(createRect(2, 2, 1, 1), { groups: ["group-out", "group-in"] });
    // A third member of the outer group only, so the outer one has two children and stays.
    const c = Object.assign(createRect(4, 4, 1, 1), { groups: ["group-out"] });
    const svg = formatExportSvg(doc([a, b, c]), true);
    expect(svg.match(/<g id="group-out">/g)).toHaveLength(1);
    expect(svg.match(/<g id="group-in">/g)).toHaveLength(1);
    const back = importSvgFile(svg, { keepIds: true });
    expect(back.elements[1]!.groups).toEqual(["group-out", "group-in"]);
  });

  test("a group transform is baked into the coordinates", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><g transform="translate(10 20)">' +
        '<rect width="5" height="5"/><rect x="9" width="5" height="5"/></g></svg>'
    );
    expect(r.elements[0]).toMatchObject({ type: "rect", x: 10, y: 20 });
    expect(r.elements[1]).toMatchObject({ type: "rect", x: 19, y: 20 });
  });

  test("an element's own transform is baked in too", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4" transform="scale(3)"/></svg>'
    );
    expect(r.elements[0]).toMatchObject({ type: "rect", width: 12, height: 12 });
  });

  test("one group split across two <g> is gathered back into one", () => {
    // Editing the SVG text by hand can leave the same group id on two separate <g> elements.
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg">' +
        '<g id="group-a"><rect id="r1" width="1" height="1"/></g>' +
        '<rect id="r2" width="1" height="1"/>' +
        '<g id="group-a"><rect id="r3" width="1" height="1"/></g>' +
        "</svg>",
      { keepIds: true }
    );
    expect(r.elements.map((e) => e.name)).toEqual(["r1", "r3", "r2"]);
    expect(formatExportSvg(doc(r.elements), true).match(/<g id="group-a">/g)).toHaveLength(1);
  });
});

describe("small artboards", () => {
  const sized = (width: number, height: number, elements: SceneElement[]) =>
    formatExportSvg({ artboard: { width, height }, elements }, true);

  test("coordinates keep the decimals a small drawing needs, by its longer side", () => {
    const at = (width: number, height: number) => coordinateFormat({ width, height })(1.23456);
    expect([at(512, 512), at(500, 24), at(499, 24), at(50, 50), at(49, 24), at(1, 1)]).toEqual([
      1, 1, 1.2, 1.2, 1.23, 1.23,
    ]);
  });

  test("a 24-unit icon keeps its shape", () => {
    const d = "M 12 2 C 6.48 2 2 6.48 2 12 C 2 17.52 6.48 22 12 22 Z";
    const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
    expect(sized(24, 24, importSvgFile(file).elements)).toContain(`d="${d}"`);
  });

  test("export -> import -> export is byte-for-byte stable at every precision", () => {
    // The same numbers every run.
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (const size of [1, 5, 24, 49, 50, 100, 499, 500, 1000]) {
      for (let i = 0; i < 60; i++) {
        const n = () => random() * size;
        const turn = () => ({ rotation: Math.round(random() * 3590) / 10 });
        const elements = [
          Object.assign(createRect(n(), n(), n() + size / 4, n() + size / 4), turn()),
          Object.assign(createEllipse(n(), n(), n() + size / 4, n() + size / 4), turn()),
          createLine(n(), n(), n(), n()),
          createPolygon([
            { x: n(), y: n() },
            { x: n(), y: n() },
            { x: n(), y: n() },
          ]),
          createPath(
            [0, 1, 2].map(() => anchor(n(), n(), { x: n(), y: n() }, { x: n(), y: n() })),
            true
          ),
        ];
        const first = sized(size, size, elements);
        const back = importSvgFile(first, { keepIds: true });
        expect(back.artboard).toEqual({ width: size, height: size });
        expect(sized(size, size, back.elements)).toBe(first);
      }
    }
  });

  test("a corner between short handles stays a corner, a rounded smooth point stays smooth", () => {
    const points = (d: string) => {
      const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
      return (importSvgFile(file).elements[0] as unknown as { points: Anchor[] }).points;
    };
    // 37 degrees off a line: only coordinates rounded to whole units could hide that much.
    expect(points("M 2.5 12 C 4 10 10 12 12 12 C 13.2 12.9 18 16 20.5 12")[1]!.smooth).toBe(false);
    expect(points("M 2.5 12 C 4 10 10 11.5 12 12 C 13.2 12.31 18 16 20.5 12")[1]!.smooth).toBe(
      true
    );
  });
});

describe("uniform shapes", () => {
  test("an ellipse with equal radii exports as a circle, and a circle comes in as one", () => {
    const e = createEllipse(50, 50, 20, 20);
    const svg = formatExportSvg(doc([e]), true);
    expect(svg).toContain("<circle id=");
    expect(svg).toContain('r="20"');
    const back = importSvgFile(svg);
    expect(back.elements[0]).toMatchObject({ type: "ellipse", rx: 20, ry: 20 });
  });

  test("export stays byte-for-byte stable across that round trip", () => {
    const first = formatExportSvg(doc([createEllipse(50, 50, 20, 20)]), true);
    const back = importSvgFile(first, { keepIds: true });
    expect(formatExportSvg({ artboard: doc([]).artboard, elements: back.elements }, true)).toBe(
      first
    );
  });
});

describe("path data the old parser dropped", () => {
  const points = (d: string) => {
    const r = importSvgFile(
      `<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}" stroke="#000"/></svg>`
    );
    const el = r.elements[0]!;
    return el.type === "path" ? el.points : [];
  };

  test("a command repeats implicitly", () => {
    expect(points("M0 0 L10 0 20 0 30 0").map((p) => p.x)).toEqual([0, 10, 20, 30]);
  });

  test("a repeated moveto continues as a lineto", () => {
    expect(points("M0 0 10 0 20 0").map((p) => p.x)).toEqual([0, 10, 20]);
  });

  test("a run of cubics keeps every segment", () => {
    expect(points("M0 0 C1 1 2 2 3 3 4 4 5 5 6 6")).toHaveLength(3);
  });

  test("a quadratic becomes the cubic that draws the same curve", () => {
    const pts = points("M0 0 Q30 0 30 30");
    expect(pts).toHaveLength(2);
    // c1 = p0 + 2/3 (q - p0), c2 = p3 + 2/3 (q - p3).
    expect(pts[0]!.hOut).toEqual({ x: 20, y: 0 });
    expect(pts[1]!.hIn).toEqual({ x: 30, y: 10 });
  });

  test("the smooth shorthands reflect the previous control point", () => {
    const cubic = points("M0 0 C0 10 10 10 10 0 S20 -10 20 0");
    expect(cubic).toHaveLength(3);
    expect(cubic[1]!.hOut).toEqual({ x: 10, y: -10 });
    expect(points("M0 0 Q10 10 20 0 T40 0")).toHaveLength(3);
  });

  test("Z closes back to the start without a second anchor there", () => {
    // The anchor it used to add was dropped by the next import, so the file changed each trip.
    expect(points("M0 0 L10 0 L10 10 Z")).toHaveLength(3);
  });

  test("handles in line through a point import linked; any other pair is a cusp", () => {
    const smooth = points("M0 0 C0 10 10 10 20 10 C30 10 40 10 40 0");
    expect(smooth[1]!.smooth).toBe(true);
    const cusp = points("M0 0 C0 10 10 10 20 10 C20 0 40 10 40 0");
    expect(cusp[1]!.smooth).toBe(false);
  });

  test("relative commands are resolved against the current point", () => {
    expect(points("M10 10 l10 0 l0 10").map((p) => [p.x, p.y])).toEqual([
      [10, 10],
      [20, 10],
      [20, 20],
    ]);
  });

  test("an arc is approximated and lands exactly on its endpoint", () => {
    const pts = points("M0 50 A50 50 0 0 1 100 50");
    expect(pts.length).toBeGreaterThan(2);
    const end = pts[pts.length - 1]!;
    expect([Math.round(end.x), Math.round(end.y)]).toEqual([100, 50]);
    // Halfway round a half circle of radius 50 centred at (50,50): the top of the arc.
    const mid = pts[Math.floor(pts.length / 2)]!;
    expect(Math.round(mid.y)).toBe(0);
  });

  test("an arc with a zero radius degenerates to a line", () => {
    expect(points("M0 0 A0 0 0 0 1 10 10")).toHaveLength(2);
  });
});

describe("gradients", () => {
  const gradient = (over: Partial<SceneElement>) =>
    Object.assign(createRect(0, 0, 100, 50), { fillEnabled: true, fillType: "linear" }, over);

  test("every stop is written out, in order", () => {
    const el = gradient({
      fillStops: [
        { offset: 0, color: "#ff0000", opacity: 1 },
        { offset: 0.4, color: "#00ff00", opacity: 0.5 },
        { offset: 1, color: "#0000ff", opacity: 1 },
      ],
    });
    const svg = formatExportSvg(doc([el]), true);
    expect(svg.match(/<stop /g)).toHaveLength(3);
    expect(svg).toContain('offset="0.4" stop-color="#00ff00" stop-opacity="0.5"');
  });

  test("the gradient's ends are written as coordinates, not an angle", () => {
    const el = gradient({ fillFrom: { x: 0.25, y: 0 }, fillTo: { x: 0.75, y: 1 } });
    expect(formatExportSvg(doc([el]), true)).toContain('x1="0.25" y1="0" x2="0.75" y2="1"');
  });

  test("a radial gradient's centre and radius come from the same two points", () => {
    const el = gradient({
      fillType: "radial",
      fillFrom: { x: 0.5, y: 0.5 },
      fillTo: { x: 0.9, y: 0.5 },
    });
    expect(formatExportSvg(doc([el]), true)).toContain('cx="0.5" cy="0.5" r="0.4"');
  });

  test("three stops survive a round trip", () => {
    const el = gradient({
      fillStops: [
        { offset: 0, color: "#ff0000", opacity: 1 },
        { offset: 0.4, color: "#00ff00", opacity: 1 },
        { offset: 1, color: "#0000ff", opacity: 1 },
      ],
    });
    const back = importSvgFile(formatExportSvg(doc([el]), true), { keepIds: true });
    expect(back.elements[0]!.fillStops).toHaveLength(3);
    expect(back.elements[0]!.fillStops[1]).toMatchObject({ offset: 0.4, color: "#00ff00" });
  });

  test("percentages are read as fractions", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><defs>' +
        '<linearGradient id="g" x1="10%" y1="0%" x2="90%" y2="0%">' +
        '<stop offset="20%" stop-color="#ff0000"/><stop offset="100%" stop-color="#0000ff"/>' +
        "</linearGradient></defs>" +
        '<rect width="10" height="10" fill="url(#g)"/></svg>'
    );
    expect(r.elements[0]!.fillFrom).toEqual({ x: 0.1, y: 0 });
    expect(r.elements[0]!.fillStops[0]!.offset).toBeCloseTo(0.2);
  });

  test("a userSpaceOnUse gradient is converted to the shape's own box", () => {
    const r = importSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><defs>' +
        '<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="100" y1="0" x2="200" y2="0">' +
        '<stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/>' +
        "</linearGradient></defs>" +
        '<rect x="100" y="0" width="100" height="50" fill="url(#g)"/></svg>'
    );
    expect(r.elements[0]!.fillFrom).toEqual({ x: 0, y: 0 });
    expect(r.elements[0]!.fillTo).toEqual({ x: 1, y: 0 });
  });
});

describe("rotation round trip", () => {
  test("a rotated rect stays a rect through export and import", () => {
    const el = Object.assign(createRect(10, 20, 100, 50), { rotation: 30 });
    const svg = formatExportSvg(doc([el]), true);
    expect(svg).toContain("<rect ");
    expect(svg).toContain('transform="rotate(30 60 45)"');
    const back = importSvgFile(svg, { keepIds: true });
    expect(back.elements[0]!.type).toBe("rect");
    expect(Math.round(back.elements[0]!.rotation ?? 0)).toBe(30);
  });

  test("export is byte-for-byte stable across that trip", () => {
    const el = Object.assign(createRect(10, 20, 100, 50), { rotation: 30 });
    const first = formatExportSvg(doc([el]), true);
    const back = importSvgFile(first, { keepIds: true });
    expect(formatExportSvg({ artboard: doc([]).artboard, elements: back.elements }, true)).toBe(
      first
    );
  });

  test("a rotated ellipse keeps its type too", () => {
    const el = Object.assign(createEllipse(50, 50, 30, 10), { rotation: 45 });
    const back = importSvgFile(formatExportSvg(doc([el]), true), { keepIds: true });
    expect(back.elements[0]!.type).toBe("ellipse");
    expect(Math.round(back.elements[0]!.rotation ?? 0)).toBe(45);
  });
});

describe("compound paths", () => {
  const svg = (inner: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`;
  const ring =
    '<path d="M 0 0 L 40 0 L 40 40 L 0 40 Z M 10 10 L 10 30 L 30 30 L 30 10 Z" fill="#000000" fill-rule="evenodd"/>';

  test("every moveto starts an outline of its own, in one path", () => {
    const [el] = importSvgFile(svg(ring)).elements;
    expect(el!.type).toBe("path");
    if (el!.type !== "path") return;
    expect(el.points).toHaveLength(8);
    expect(el.subpaths).toEqual([4]);
    expect(el.closed).toBe(true);
    expect(el.fillRule).toBe("evenodd");
  });

  test("the outlines and the fill rule survive the round trip byte for byte", () => {
    const first = formatExportSvg(doc(importSvgFile(svg(ring)).elements), true);
    expect(first).toContain("Z M 10 10");
    expect(first).toContain('fill-rule="evenodd"');
    const back = importSvgFile(first, { keepIds: true });
    const second = formatExportSvg({ artboard: back.artboard!, elements: back.elements }, true);
    expect(second).toBe(first);
  });

  test("open and closed outlines in one d become a path of each kind", () => {
    const els = importSvgFile(
      svg('<path d="M 0 0 L 10 0 L 10 10 Z M 20 0 L 30 0" stroke="#000"/>')
    ).elements;
    expect(els.map((e) => e.type === "path" && e.closed)).toEqual([true, false]);
  });

  test("a stray moveto draws nothing and leaves no point behind", () => {
    const [el] = importSvgFile(
      svg('<path d="M 5 5 M 0 0 L 10 0 L 10 10 Z" fill="#000"/>')
    ).elements;
    expect(el!.type === "path" && el!.points.length).toBe(3);
  });
});

describe("dash patterns", () => {
  test("a dash pattern is written, read back, and stable", () => {
    const line = createLine(0, 0, 100, 0);
    line.dash = [6, 4];
    const first = formatExportSvg(doc([line]), true);
    expect(first).toContain('stroke-dasharray="6 4"');
    const back = importSvgFile(first, { keepIds: true });
    expect(back.elements[0]!.dash).toEqual([6, 4]);
    expect(formatExportSvg({ artboard: back.artboard!, elements: back.elements }, true)).toBe(
      first
    );
  });

  test("none, negatives and all zeros are a solid line", () => {
    for (const d of ["none", "4 -2", "0 0", ""]) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><line x1="0" y1="0" x2="9" y2="0" stroke="#000" stroke-dasharray="${d}"/></svg>`;
      expect(importSvgFile(svg).elements[0]!.dash).toBeUndefined();
    }
  });
});

describe("guides", () => {
  test("are saved with the document only when there are any, and never exported", () => {
    const state = createInitialState();
    expect(serializeProject(state)).not.toHaveProperty("guides");
    const withGuides = { ...state, guides: { x: [100], y: [50] } };
    expect(serializeProject(withGuides).guides).toEqual({ x: [100], y: [50] });
    expect(formatExportSvg(withGuides, true)).not.toContain("100");
  });
});

describe("paints", () => {
  const STOPS = '<stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/>';

  test("a stroke can be a gradient, written in the shape's own coordinates", () => {
    const [el] = importSvgFile(
      svg(
        '<path d="M20 48 H56" stroke="url(#g)" stroke-width="6"/>',
        `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="12" y1="48" x2="94" y2="48">${STOPS}</linearGradient>`
      )
    ).elements;
    expect(el!.strokeType).toBe("linear");
    expect(el!.stroke).toBe("#ff0000");
    const out = formatExportSvg(doc([el!]));
    // Box fractions would draw nothing on a line with no height: the stroke's are absolute.
    expect(out).toContain('gradientUnits="userSpaceOnUse" x1="12" y1="48" x2="94" y2="48"');
    expect(out).toContain(`stroke="url(#grad-${el!.id}-stroke)"`);
  });

  test("a fill and a stroke can each have their own gradient", () => {
    const [el] = importSvgFile(
      svg(
        '<rect x="0" y="0" width="10" height="10" fill="url(#a)" stroke="url(#b)"/>',
        `<linearGradient id="a">${STOPS}</linearGradient><radialGradient id="b">${STOPS}</radialGradient>`
      )
    ).elements;
    expect([el!.fillType, el!.strokeType]).toEqual(["linear", "radial"]);
  });

  test("a gradient takes its stops and geometry through href, as Inkscape writes it", () => {
    const [el] = importSvgFile(
      svg(
        '<rect x="0" y="0" width="10" height="10" fill="url(#geometry)"/>',
        `<linearGradient id="colours">${STOPS}</linearGradient><linearGradient id="geometry" xlink:href="#colours" x1="0" y1="0" x2="0" y2="1"/>`
      )
    ).elements;
    expect(el!.fillType).toBe("linear");
    expect(el!.fillStops.map((s) => s.color)).toEqual(["#ff0000", "#0000ff"]);
    expect([el!.fillFrom, el!.fillTo]).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 1 },
    ]);
  });

  test("gradientTransform turns the gradient", () => {
    const [el] = importSvgFile(
      svg(
        '<rect x="0" y="0" width="10" height="10" fill="url(#g)"/>',
        `<linearGradient id="g" gradientTransform="rotate(90 0.5 0.5)">${STOPS}</linearGradient>`
      )
    ).elements;
    const r = (p: { x: number; y: number }) => ({ x: +p.x.toFixed(6), y: +p.y.toFixed(6) });
    // Left to right, turned a quarter about the middle: top to bottom.
    expect([r(el!.fillFrom), r(el!.fillTo)]).toEqual([
      { x: 1, y: 0 },
      { x: 1, y: 1 },
    ]);
  });

  test("opacity on a shape and its groups, and a colour's alpha, fold into its paints", () => {
    const [el] = importSvgFile(
      svg(
        '<g opacity="0.5"><rect width="10" height="10" opacity="0.5" fill="rgba(255, 0, 0, 0.5)" stroke="#00ff0080"/></g>'
      )
    ).elements;
    expect(el!.fill).toBe("#ff0000");
    expect(el!.fillOpacity).toBeCloseTo(0.125);
    expect(el!.stroke).toBe("#00ff00");
    expect(el!.strokeOpacity).toBeCloseTo(0.25 * (128 / 255));
  });

  test("currentColor is the inherited color", () => {
    const [el] = importSvgFile(
      svg('<g color="#123456"><rect width="10" height="10" fill="currentColor"/></g>')
    ).elements;
    expect(el!.fill).toBe("#123456");
  });

  test("a url paint that names nothing falls back to what follows it, or to none", () => {
    const [a, b] = importSvgFile(
      svg(
        '<rect width="10" height="10" fill="url(#nothing) #00ff00"/><rect width="10" height="10" fill="url(#nothing)" stroke="#000"/>'
      )
    ).elements;
    expect([a!.fillEnabled, a!.fill]).toEqual([true, "#00ff00"]);
    expect(b!.fillEnabled).toBe(false);
  });
});

describe("stylesheets", () => {
  test("a class styles the shapes it is on, as Illustrator writes them", () => {
    const [el] = importSvgFile(
      svg(
        '<rect class="cls-1" width="10" height="10"/>',
        "<style>.cls-1 { fill: #ff0000; stroke: #0000ff; stroke-width: 3px; }</style>"
      )
    ).elements;
    expect([el!.fillEnabled, el!.fill, el!.stroke, el!.strokeWidth]).toEqual([
      true,
      "#ff0000",
      "#0000ff",
      3,
    ]);
  });

  test("the more specific rule wins, and the element's own style beats every rule", () => {
    const [a, b] = importSvgFile(
      svg(
        '<rect id="x" class="c" width="1" height="1"/><rect class="c" width="1" height="1" style="fill: #00ff00"/>',
        "<style>#x { fill: #0000ff } .c { fill: #ff0000 } rect { fill: #ffffff }</style>"
      )
    ).elements;
    expect(a!.fill).toBe("#0000ff");
    expect(b!.fill).toBe("#00ff00");
  });

  test("a rule beats a presentation attribute, and media queries are passed over", () => {
    const [el] = importSvgFile(
      svg(
        '<rect class="c" width="1" height="1" fill="#000000"/>',
        "<style>@media print { .c { fill: #0000ff } } .c { fill: #ff0000 }</style>"
      )
    ).elements;
    expect(el!.fill).toBe("#ff0000");
  });
});

describe("copies and viewports", () => {
  test("a <use> places a copy of what it points at", () => {
    const { elements } = importSvgFile(
      svg(
        '<rect id="box" x="0" y="0" width="10" height="10" fill="#ff0000"/><use href="#box" x="20" y="5"/><use xlink:href="#box" transform="translate(40 0)"/>'
      )
    );
    expect(elements.map((e) => (e.type === "rect" ? [e.x, e.y] : null))).toEqual([
      [0, 0],
      [20, 5],
      [40, 0],
    ]);
  });

  test("a <symbol> is fitted into the size its <use> gives it", () => {
    const [el] = importSvgFile(
      svg(
        '<use href="#icon" x="10" y="10" width="20" height="20" fill="#ff0000"/>',
        '<symbol id="icon" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol>'
      )
    ).elements;
    expect(el).toMatchObject({
      type: "rect",
      x: 10,
      y: 10,
      width: 20,
      height: 20,
      fill: "#ff0000",
    });
  });

  test("a <use> of something that holds it, or of nothing, is dropped and reported", () => {
    const result = importSvgFile(
      svg('<g id="loop"><rect width="1" height="1"/><use href="#loop"/></g><use href="#none"/>')
    );
    expect(result.elements).toHaveLength(1);
    expect(result.skipped).toEqual(["2 broken <use> references"]);
  });

  test("an <svg> inside the file is placed where its viewport puts it", () => {
    const [el] = importSvgFile(
      svg(
        '<svg x="50" y="50" width="20" height="20" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
      )
    ).elements;
    expect(el).toMatchObject({ type: "rect", x: 50, y: 50, width: 20, height: 20 });
  });
});

describe("what an import leaves out", () => {
  test("is listed, counted", () => {
    const { skipped } = importSvgFile(
      svg(
        '<rect width="1" height="1" clip-path="url(#c)"/><rect width="1" height="1" clip-path="url(#c)" filter="url(#f)"/><image href="x.png"/>',
        '<clipPath id="c"><rect width="1" height="1"/></clipPath><filter id="f"/>'
      )
    );
    expect(skipped).toEqual(["2 clip paths", "1 filter", "1 embedded image"]);
  });

  test("is nothing for a file the app wrote itself", () => {
    expect(importSvgFile(formatExportSvg(doc(sampleElements()), true)).skipped).toEqual([]);
  });
});

describe("a stored element missing a style", () => {
  test("takes the default for it, so it can still be drawn", () => {
    const partial = { ...createRect(0, 0, 10, 10) } as Partial<SceneElement>;
    delete partial.strokeFrom;
    delete partial.fillStops;
    const el = cleanElement(partial as SceneElement)!;
    expect(el.strokeFrom).toEqual({ x: 0, y: 0.5 });
    expect(el.fillStops).toHaveLength(2);
  });

  test("malformed paint data is completed once before internal readers see it", () => {
    const raw = {
      ...createRect(0, 0, 10, 10),
      strokeType: "unknown",
      strokeWidth: Number.NaN,
      markerEnd: "unknown",
      fillFrom: null,
      fillTo: { x: Number.NaN, y: 1 },
      fillStops: [null, { offset: Number.NaN }, { offset: 0.3, color: "#123456", opacity: 1 }],
    };
    const el = cleanElement(raw)!;
    expect(el.strokeType).toBe("solid");
    expect(el.strokeWidth).toBe(2);
    expect(el.markerEnd).toBe("none");
    expect(el.fillFrom).toEqual({ x: 0, y: 0.5 });
    expect(el.fillTo).toEqual({ x: 1, y: 0.5 });
    expect(el.fillStops).toHaveLength(2);
    expect(el.fillStops.every((stop) => Number.isFinite(stop.offset))).toBe(true);
    expect(formatExportSvg(doc([el]))).not.toContain("NaN");
  });

  test("completed styles are owned, sorted and leave the input untouched", () => {
    const raw = createRect(0, 0, 10, 10, {
      fillStops: [
        { offset: 1, color: "#ffffff", opacity: 1 },
        { offset: 0, color: "#123456", opacity: 0.5 },
      ],
    });
    const el = cleanElement(raw)!;
    expect(el.fillStops.map((stop) => stop.offset)).toEqual([0, 1]);
    el.fillStops[0]!.color = "#ff0000";
    el.fillFrom.x = 0.75;
    expect(raw.fillStops[0]!.color).toBe("#123456");
    expect(raw.fillFrom.x).toBe(0);
    expect("id" in el.fillFrom).toBe(false);
  });
});
