import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();

// Browsers send `selectionchange` once the code that moved the selection is done. happy-dom sends it
// at once, in the middle of CodeMirror's own update, which refuses it: nothing is wrong, so it is
// left out of the output, where it would hide an error that matters.
// oxlint-disable-next-line no-console
const report = console.error;
// oxlint-disable-next-line no-console
console.error = (...args: unknown[]) => {
  const [error] = args;
  if (error instanceof Error && error.message.startsWith("Calls to EditorView.update")) return;
  report(...args);
};
