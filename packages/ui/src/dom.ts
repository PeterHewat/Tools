/** Small DOM helpers the apps would otherwise each write for themselves. */

import { iconSvg } from "./icons.js";

export function escapeXml(value: unknown): string {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
export function escapeAttr(value: unknown): string {
  return escapeXml(value).replace(/"/g, "&quot;");
}

/** Toggle buttons expose their state to accessibility and CSS through the same attribute. */
export const isPressed = (button: HTMLElement): boolean =>
  button.getAttribute("aria-pressed") === "true";

export function setPressed(button: HTMLElement, on: boolean): void {
  button.setAttribute("aria-pressed", String(on));
}

/**
 * A setting that is on or off is a `.ui-switch` button with role="switch", its state in
 * aria-checked (styles in controls.css). Its label is a <label> around it or for it.
 */
export const isOn = (button: HTMLElement): boolean =>
  button.getAttribute("aria-checked") === "true";

export function setOn(button: HTMLElement, on: boolean): void {
  button.setAttribute("aria-checked", String(on));
}

/** A switch that turns over when pressed, then says so. */
export function bindSwitch(button: HTMLElement, onChange: (on: boolean) => void): void {
  button.addEventListener("click", () => {
    setOn(button, !isOn(button));
    onChange(isOn(button));
  });
}

const BYTE_UNITS = ["KB", "MB", "GB", "TB"];

/** File sizes in bytes up to terabytes, rounded to one decimal consistently at unit boundaries. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const tenths = (value: number) => Math.round(value * 10) / 10;
  let value = bytes / 1024;
  let unit = 0;
  while (tenths(value) >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${tenths(value)} ${BYTE_UNITS[unit]}`;
}

/** The element with this id, of the type given (an `HTMLElement` unless said otherwise). */
export function byId<T extends Element = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as Element as T;
}

/** Saves a file to the user's downloads. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Revoking in the same tick can cancel the download in Firefox and Safari.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  downloadBlob(filename, new Blob([text], { type: mime }));
}

/**
 * Copies text, and flashes `.copied` on the button that asked for it. False when the clipboard
 * refused (no permission, insecure context), so the caller can offer a download instead.
 */
export async function copyText(text: string, button?: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return false;
  }
  if (button) {
    button.classList.add("copied");
    setTimeout(() => button.classList.remove("copied"), 1000);
  }
  return true;
}

/** Opens the system file picker; resolves with the chosen files (empty when cancelled). */
export function pickFiles(accept = "", multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

/** Accepts files dropped anywhere on `target`, marking it `.dragging` while something hovers. */
export function onFileDrop(target: HTMLElement, handle: (files: File[]) => void): void {
  let depth = 0;
  const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
  const enter = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    depth += 1;
    target.classList.add("dragging");
  };
  const leave = () => {
    depth = Math.max(0, depth - 1);
    if (!depth) target.classList.remove("dragging");
  };
  const over = (e: DragEvent) => {
    if (hasFiles(e)) e.preventDefault();
  };
  const drop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    target.classList.remove("dragging");
    handle([...(e.dataTransfer?.files ?? [])]);
  };
  target.addEventListener("dragenter", enter);
  target.addEventListener("dragleave", leave);
  target.addEventListener("dragover", over);
  target.addEventListener("drop", drop);
}

type Child = Node | string | false | undefined | null;

/** An element with attributes (`class`, `aria-*`, `data-*`, …) and children. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? "" : value);
  }
  for (const child of children) if (child) element.append(child);
  return element;
}

/** A copy button for a value, flashing when copied; `onFail` when the clipboard refuses. */
export function copyButton(
  label: string,
  value: () => string,
  onFail: () => void
): HTMLButtonElement {
  const button = h(
    "button",
    { type: "button", class: "ui-btn ui-icon-btn", "aria-label": label, title: label },
    iconSvg("copy")
  );
  button.addEventListener("click", async () => {
    if (!(await copyText(value(), button))) onFail();
  });
  return button;
}

/** Pressed state for a set of buttons that pick one value. */
export function press(buttons: Iterable<HTMLElement>, attribute: string, value: string): void {
  for (const button of buttons)
    button.setAttribute("aria-pressed", String(button.dataset[attribute] === value));
}
