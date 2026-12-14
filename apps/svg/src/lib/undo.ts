import { getState, restoreDocument, snapshotDocument } from "./state.js";
import type { DocumentState } from "./types.js";
import { forgetTurns } from "./session.js";

const MAX = 100;
/** The drawing at one moment, and the path the pen was in the middle of. */
interface Step {
  document: DocumentState;
  pathId: string | null;
}
const undoStack: Step[] = [];
const redoStack: Step[] = [];
/** Goes up with every undo and redo, so an edit still open knows its step was taken back. */
let turns = 0;

const now = (): Step => ({
  document: snapshotDocument(),
  pathId: getState().drawing?.activePathId ?? null,
});

/**
 * Shows a step. With the pen still chosen, the path it was drawing goes on from there; with
 * another tool, a path of a single point, which nothing would show, is left out.
 */
function show({ document, pathId }: Step): void {
  turns++;
  if (getState().tool === "pen") restoreDocument(document, pathId);
  else
    restoreDocument({
      ...document,
      elements: document.elements.filter(
        (el) => el.id !== pathId || el.type !== "path" || el.points.length > 1
      ),
    });
  forgetTurns();
}

export function pushUndo(): void {
  undoStack.push(now());
  if (undoStack.length > MAX) undoStack.shift();
  redoStack.length = 0;
}

export function undo(): boolean {
  const prev = undoStack.pop();
  if (!prev) return false;
  redoStack.push(now());
  show(prev);
  return true;
}

/** Takes the last step back as if it was never made: nothing to redo. */
export function dropStep(): void {
  const prev = undoStack.pop();
  if (prev) show(prev);
}

export function redo(): boolean {
  const next = redoStack.pop();
  if (!next) return false;
  undoStack.push(now());
  show(next);
  return true;
}

export const canUndo = (): boolean => undoStack.length > 0;
export const canRedo = (): boolean => redoStack.length > 0;

export function clearHistory(): void {
  undoStack.length = 0;
  redoStack.length = 0;
}

/**
 * One undo step for an edit made of many changes - typing in a field, dragging in a colour
 * picker: `step()` pushes an undo step the first time it is called, and nothing after that until
 * the step is undone. A new edit takes a new stepper.
 */
export function undoStepper(): () => void {
  let pushedAt = -1;
  return () => {
    if (pushedAt === turns) return;
    pushedAt = turns;
    pushUndo();
  };
}
