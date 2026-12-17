/**
 * The Markdown preview: the DOM built from the plain node model `renderMarkdown` makes, with
 * `createElement`, `setAttribute` (only the attributes the model carries) and text nodes. Nothing
 * here parses HTML, so note text can never become markup.
 */
import { HEADING_PREFIX } from "./lib/links.js";
import { renderMarkdown, type RNode } from "./lib/render.js";

const VOID = new Set(["hr", "br", "img", "input"]);

/** A render that took longer than this, in ms, froze the page: the next waits for Refresh. */
export const SLOW_RENDER = 500;

/**
 * How long to wait after typing before re-rendering; null when it waits for Refresh: above
 * 5,000,000 characters, or when the last render of this note was slow. Length alone misses
 * text that is slow for its size, such as a list nested a thousand deep.
 */
export function previewDelay(length: number, lastRender = 0): number | null {
  if (lastRender > SLOW_RENDER) return null;
  if (length <= 1_000_000) return 300;
  if (length <= 5_000_000) return 1000;
  return null;
}

/** The model as DOM: `from` becomes `data-from`, a task's `at` becomes `data-at`. */
export function buildNodes(nodes: readonly RNode[], doc: Document): DocumentFragment {
  const out = doc.createDocumentFragment();
  for (const node of nodes) {
    if (typeof node === "string") {
      out.append(doc.createTextNode(node));
      continue;
    }
    const el = doc.createElement(node.tag);
    for (const [name, value] of Object.entries(node.attrs ?? {})) el.setAttribute(name, value);
    if (node.from !== undefined) el.setAttribute("data-from", String(node.from));
    if (node.task) el.setAttribute("data-at", String(node.task.at));
    if (node.children) el.append(buildNodes(node.children, doc));
    out.append(el);
  }
  return out;
}

/** The change a tick makes, or null when the text at `at` is no longer a task marker. */
export function tickEdit(
  text: string,
  at: number,
  checked: boolean
): { from: number; to: number; insert: string } | null {
  const marker = text.slice(at, at + 3);
  if (marker !== "[ ]" && marker !== "[x]" && marker !== "[X]") return null;
  return { from: at, to: at + 3, insert: checked ? "[x]" : "[ ]" };
}

export interface Preview {
  readonly element: HTMLElement;
  /** Rebuilds from the text, and remembers it. A task box with focus keeps it. */
  render(text: string, options: { images: boolean }): void;
  /** The text last rendered; null while a placeholder or nothing shows. */
  readonly renderedText: string | null;
  /** Shows a message in place of a rendered note (a note too long to render as it is typed). */
  placeholder(message: string): void;
  /** Scrolls so the last block starting at or before `offset` is at the top. */
  followOffset(offset: number): void;
  /** The preview as HTML for Copy formatted, serialised from the DOM built here. */
  toClipboardHtml(): string;
}

/**
 * `onTick(at, checked)`: a checkbox was ticked; the box is put back at once, because the app
 * re-renders after the text changes. `onFragment(id)`: a `#fragment` link was followed; the
 * preview has already scrolled to `user-content-<id>` itself, `id` is the decoded fragment.
 */
export function createPreview(options: {
  onTick(at: number, checked: boolean): void;
  onFragment(id: string): void;
}): Preview {
  const element = document.createElement("div");
  element.className = "notes-preview md";
  element.setAttribute("role", "region");
  element.setAttribute("aria-label", "Preview");
  let renderedText: string | null = null;

  element.addEventListener("change", (event) => {
    const box = event.target;
    if (!(box instanceof HTMLInputElement) || !box.hasAttribute("data-at")) return;
    const at = Number(box.getAttribute("data-at"));
    const checked = box.checked;
    box.checked = !checked;
    options.onTick(at, checked);
  });

  element.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest('a[href^="#"]');
    if (!link || !element.contains(link)) return;
    event.preventDefault();
    let id = (link.getAttribute("href") ?? "").slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // Keep the fragment as written.
    }
    for (const el of element.querySelectorAll("[id]")) {
      if (el.id === HEADING_PREFIX + id) {
        el.scrollIntoView();
        break;
      }
    }
    options.onFragment(id);
  });

  return {
    element,
    get renderedText() {
      return renderedText;
    },
    render(text, opts) {
      renderedText = text;
      const focused = document.activeElement;
      const at = element.contains(focused) ? (focused?.getAttribute("data-at") ?? null) : null;
      element.replaceChildren(buildNodes(renderMarkdown(text, opts).nodes, document));
      // Each block reads in its own direction, Arabic and Hebrew from the right; code does not.
      for (const block of element.children)
        if (block.tagName !== "PRE") block.setAttribute("dir", "auto");
      if (at !== null)
        element
          .querySelector<HTMLElement>(`[data-at="${CSS.escape(at)}"]`)
          ?.focus({ preventScroll: true });
    },
    placeholder(message) {
      renderedText = null;
      const p = document.createElement("p");
      p.className = "notes-preview-placeholder";
      p.textContent = message;
      element.replaceChildren(p);
    },
    followOffset(offset) {
      let target: HTMLElement | null = null;
      for (const child of element.children) {
        const from = child.getAttribute("data-from");
        if (from !== null && Number(from) <= offset) target = child as HTMLElement;
        else if (from !== null) break;
      }
      // Before the second block the preview is at its top, its padding shown as in Preview.
      if (!target || target === element.firstElementChild) {
        element.scrollTop = 0;
        return;
      }
      const delta = target.getBoundingClientRect().top - element.getBoundingClientRect().top;
      element.scrollTop = Math.max(0, element.scrollTop + delta);
    },
    toClipboardHtml() {
      return [...element.childNodes].map(serialise).join("");
    },
  };
}

function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, "&quot;");
}

/** Serialises by hand: text is escaped, app attributes and classes are left out. */
function serialise(node: Node): string {
  if (node.nodeType === 3) return escapeText(node.textContent ?? "");
  if (!(node instanceof Element)) return "";
  const tag = node.tagName.toLowerCase();
  // A blocked image is its placeholder's text, not a link back to the address.
  if (node.classList.contains("md-image-off")) return escapeText(node.textContent ?? "");
  if (tag === "input")
    return node.hasAttribute("checked") || (node as HTMLInputElement).checked ? "☑ " : "☐ ";
  let attrs = "";
  for (const { name, value } of node.attributes) {
    if (name.startsWith("data-") || ["class", "aria-label", "id", "dir"].includes(name)) continue;
    attrs += value === "" ? ` ${name}` : ` ${name}="${escapeAttr(value)}"`;
  }
  if (VOID.has(tag)) return `<${tag}${attrs}>`;
  return `<${tag}${attrs}>${[...node.childNodes].map(serialise).join("")}</${tag}>`;
}
