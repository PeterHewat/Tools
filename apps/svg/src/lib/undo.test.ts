import { afterEach, describe, expect, test } from "bun:test";
import {
  createInitialState,
  getState,
  getDocumentRevision,
  mutateDocument,
  replaceState,
  selectOnly,
  setState,
  snapshotDocument,
  subscribeDocument,
} from "./state.js";
import { createPath, createPoint, createRect } from "./model.js";
import { setTool } from "./pen-commands.js";
import type { PathElement } from "./types.js";
import { clearHistory, dropStep, pushUndo, redo, undo, undoStepper } from "./undo.js";

afterEach(() => {
  clearHistory();
  replaceState(createInitialState());
});

/** A path of so many points, each its own step, with the pen still on it. */
function drawWithPen(points: number): PathElement {
  replaceState({ ...createInitialState(), tool: "pen" });
  const path = createPath([createPoint(0, 0, false)]);
  pushUndo();
  setState({ elements: [path], drawing: { activePathId: path.id, preview: null } });
  for (let k = 1; k < points; k++) {
    pushUndo();
    mutateDocument((doc) => {
      (doc.elements[0] as PathElement).points.push(createPoint(k * 10, k * k, false));
    });
  }
  return path;
}
const pointCount = () => (getState().elements[0] as PathElement | undefined)?.points.length ?? 0;

describe("undo with the pen", () => {
  test("goes back point by point with the path still being drawn", () => {
    const { id } = drawWithPen(3);
    undo();
    expect(pointCount()).toBe(2);
    expect(getState().drawing?.activePathId).toBe(id);
    undo();
    undo();
    expect(getState().elements).toHaveLength(0);
    expect(getState().drawing).toBeNull();
    redo();
    expect(pointCount()).toBe(1);
    expect(getState().drawing?.activePathId).toBe(id);
  });

  test("a point taken back leaves nothing to redo", () => {
    const { id } = drawWithPen(3);
    dropStep();
    expect(pointCount()).toBe(2);
    expect(getState().drawing?.activePathId).toBe(id);
    expect(redo()).toBe(false);
  });

  test("another tool finishes the path, and drops one of a single point", () => {
    drawWithPen(3);
    setTool("rect");
    expect(getState().elements).toHaveLength(1);
    expect(getState().drawing).toBeNull();
    drawWithPen(1);
    setTool("rect");
    expect(getState().elements).toHaveLength(0);
  });

  test("with another tool, undo never leaves a path of one point behind", () => {
    drawWithPen(2);
    setTool("select");
    undo();
    expect(getState().elements).toHaveLength(0);
    expect(getState().drawing).toBeNull();
  });
});

describe("document history", () => {
  test("an edit still open after its step is undone makes another", () => {
    replaceState(createInitialState());
    const colour = () => getState().background.color;
    const start = colour();
    const step = undoStepper();
    const pick = (color: string) => {
      step();
      setState({ background: { color, opacity: 1 } });
    };
    pick("#111111");
    pick("#222222");
    undo();
    expect(colour()).toBe(start);
    pick("#333333");
    undo();
    expect(colour()).toBe(start);
    redo();
    expect(colour()).toBe("#333333");
  });

  test("undo and redo restore drawing data while preserving the current viewport and tool", () => {
    const rect = createRect(0, 0, 40, 40);
    replaceState({ ...createInitialState(), elements: [rect], selection: selectOnly([rect.id]) });
    pushUndo();
    mutateDocument((doc) => {
      (doc.elements[0] as typeof rect).x = 100;
    });
    const viewport = { panX: 200, panY: 300, zoom: 2 };
    setState({ viewport, tool: "ellipse", finalOnly: true });
    expect(undo()).toBe(true);
    expect((getState().elements[0] as typeof rect).x).toBe(0);
    expect(getState().viewport).toBe(viewport);
    expect(getState().tool).toBe("ellipse");
    expect(getState().finalOnly).toBe(true);
    expect(redo()).toBe(true);
    expect((getState().elements[0] as typeof rect).x).toBe(100);
    expect(getState().viewport).toBe(viewport);
    expect(snapshotDocument()).not.toHaveProperty("viewport");
    expect(snapshotDocument()).not.toHaveProperty("drawing");
  });

  test("dirty revisions follow actual document changes, not history reservation or selection", () => {
    replaceState(createInitialState());
    const before = getDocumentRevision();
    let notices = 0;
    const unsubscribe = subscribeDocument(() => notices++);
    pushUndo();
    setState({ selection: selectOnly(), viewport: { panX: 0, panY: 0, zoom: 2 }, tool: "pen" });
    expect(getDocumentRevision()).toBe(before);
    expect(notices).toBe(0);
    setState({ background: { color: "#ffffff", opacity: 1 } });
    expect(getDocumentRevision()).toBe(before + 1);
    expect(notices).toBe(1);
    expect(undo()).toBe(true);
    expect(getDocumentRevision()).toBe(before + 2);
    expect(notices).toBe(2);
    unsubscribe();
  });
});
