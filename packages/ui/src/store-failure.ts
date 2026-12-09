/**
 * The screen an app shows when what it stored cannot be read by this version: the problems, the
 * stored records as they are to download, and a way to start again.
 */
import { downloadText } from "./dom.js";
import { confirmAction } from "./dialogs.js";

const pad = (n: number) => String(n).padStart(2, "0");
/** The local date, YYYY-MM-DD. */
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * What the store holds, exactly as it was read, for the screen that says it cannot be read. This
 * is not an app's export file and its Import does not take it.
 */
export function storedDump(
  records: readonly unknown[],
  prefix: string,
  now: Date
): { text: string; filename: string } {
  return {
    text: `${JSON.stringify(records, null, 2)}\n`,
    filename: `${prefix}-stored-${isoDate(now)}.json`,
  };
}

export interface StoreFailureOptions {
  title: string;
  intro: string;
  /** What is wrong, one sentence each. */
  problems: readonly string[];
  /** Every record in the store, exactly as it was read. */
  records: readonly unknown[];
  /** Prefix of the downloaded file's name, see `storedDump`. */
  dumpName: string;
  /** The confirmation's message, in the app's words. */
  clearMessage: string;
  /** Empties the store; the page reloads once it resolves. */
  clear(): Promise<void>;
  /** The app disables its controls. */
  onStop(): void;
}

const element = <K extends "p" | "h2" | "ul" | "li" | "div" | "button">(tag: K, text?: string) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Replaces `container`'s content with the failure screen. */
export function showStoreFailure(container: HTMLElement, options: StoreFailureOptions): void {
  const list = element("ul");
  for (const problem of options.problems) list.append(element("li", problem));
  const download = element("button", "Download what is stored");
  download.type = "button";
  download.className = "ui-btn ui-btn--primary";
  download.addEventListener("click", () => {
    const file = storedDump(options.records, options.dumpName, new Date());
    downloadText(file.filename, file.text, "application/json");
  });
  const clear = element("button", "Clear storage");
  clear.type = "button";
  clear.className = "ui-btn ui-btn--danger";
  clear.addEventListener("click", async () => {
    if (!(await confirmAction("Clear storage", options.clearMessage, "Clear"))) return;
    await options.clear();
    location.reload();
  });
  const actions = element("div");
  actions.className = "ui-failure-actions";
  actions.append(download, clear);
  const box = element("div");
  box.className = "ui-failure";
  box.append(element("h2", options.title), element("p", options.intro), list, actions);
  options.onStop();
  container.replaceChildren(box);
}
