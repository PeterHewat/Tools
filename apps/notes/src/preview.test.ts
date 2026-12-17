import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { SLOW_RENDER, buildNodes, createPreview, previewDelay, tickEdit } from "./preview.js";

function make() {
  const ticks: [number, boolean][] = [];
  const frags: string[] = [];
  const preview = createPreview({
    onTick: (at, checked) => ticks.push([at, checked]),
    onFragment: (id) => frags.push(id),
  });
  document.body.append(preview.element);
  return { preview, ticks, frags };
}

describe("buildNodes", () => {
  test("text is a text node, never markup", () => {
    const frag = buildNodes(["<img src=x onerror=alert(1)>"], document);
    const host = document.createElement("div");
    host.append(frag);
    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toBe("<img src=x onerror=alert(1)>");
  });
  test("sets exactly the model's attributes, plus data-from", () => {
    const frag = buildNodes(
      [
        {
          tag: "a",
          attrs: { href: "https://x.test/", target: "_blank", rel: "noopener noreferrer" },
          from: 4,
          children: ["x"],
        },
      ],
      document
    );
    const host = document.createElement("div");
    host.append(frag);
    const a = host.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("https://x.test/");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(a.getAttribute("data-from")).toBe("4");
    expect(a.attributes.length).toBe(4);
  });
  test("a task checkbox is enabled and carries data-at", () => {
    const frag = buildNodes(
      [{ tag: "input", attrs: { type: "checkbox" }, task: { at: 3 } }],
      document
    );
    const host = document.createElement("div");
    host.append(frag);
    const box = host.querySelector("input")!;
    expect(box.hasAttribute("disabled")).toBe(false);
    expect(box.getAttribute("data-at")).toBe("3");
  });
});

describe("render", () => {
  test("script and javascript links never reach the DOM", () => {
    const { preview } = make();
    preview.render("<script>alert(1)</script>\n\n[x](javascript:1)", { images: false });
    expect(preview.element.querySelector("script, a[href^=javascript]")).toBeNull();
    expect(preview.renderedText).toBe("<script>alert(1)</script>\n\n[x](javascript:1)");
    expect(preview.element.getAttribute("role")).toBe("region");
    expect(preview.element.getAttribute("aria-label")).toBe("Preview");
    expect(preview.element.className).toBe("notes-preview md");
  });
  test("ticking calls onTick and puts the box back", () => {
    const { preview, ticks } = make();
    preview.render("- [ ] a\n", { images: false });
    const box = preview.element.querySelector("input")!;
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    expect(ticks).toEqual([[2, true]]);
    expect(box.checked).toBe(false);
  });
  test("a #fragment link scrolls to the heading and reports the id", () => {
    const { preview, frags } = make();
    preview.render("[go](#my-head)\n\n# My head\n", { images: false });
    const heading = preview.element.querySelector("h1")!;
    let scrolled = 0;
    heading.scrollIntoView = () => void scrolled++;
    const a = preview.element.querySelector("a")!;
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(frags).toEqual(["my-head"]);
    expect(scrolled).toBe(1);
  });
  test("followOffset puts the last block at or before the offset at the top", () => {
    const { preview } = make();
    preview.render("one\n\ntwo\n\nthree\n", { images: false });
    const blocks = [...preview.element.children] as HTMLElement[];
    expect(blocks.map((b) => b.getAttribute("data-from"))).toEqual(["0", "5", "10"]);
    // 16px of padding above the first block.
    preview.element.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
    blocks.forEach(
      (b, i) =>
        (b.getBoundingClientRect = () =>
          ({ top: 116 + i * 50 - preview.element.scrollTop }) as DOMRect)
    );
    preview.followOffset(7);
    expect(preview.element.scrollTop).toBe(66);
    preview.followOffset(12);
    expect(preview.element.scrollTop).toBe(116);
    // In the first block the preview is at its very top, padding and all.
    preview.followOffset(3);
    expect(preview.element.scrollTop).toBe(0);
    preview.followOffset(0);
    expect(preview.element.scrollTop).toBe(0);
  });
});

describe("toClipboardHtml", () => {
  test("escapes text, drops app attributes, checkboxes become marks", () => {
    const { preview } = make();
    preview.render("# T <b>\n\n- [x] done & dusted\n- [ ] open\n", { images: false });
    const html = preview.toClipboardHtml();
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain("☑");
    expect(html).toContain("☐");
    expect(html).not.toContain("data-");
    expect(html).not.toContain("<input");
    expect(html).toContain("done &amp; dusted");
  });
  test("remote image kept with images on, placeholder text when off", () => {
    const { preview } = make();
    const md = "![cat](https://img.test/c.png)";
    preview.render(md, { images: true });
    expect(preview.toClipboardHtml()).toContain('src="https://img.test/c.png"');
    preview.render(md, { images: false });
    const off = preview.toClipboardHtml();
    expect(off).not.toContain("<img");
    expect(off).not.toContain("src=");
    expect(off).toContain("cat · img.test");
  });
});

describe("tickEdit", () => {
  test("checks and unchecks", () => {
    expect(tickEdit("- [ ] a", 2, true)).toEqual({ from: 2, to: 5, insert: "[x]" });
    expect(tickEdit("- [x] a", 2, false)).toEqual({ from: 2, to: 5, insert: "[ ]" });
    expect(tickEdit("- [X] a", 2, false)).toEqual({ from: 2, to: 5, insert: "[ ]" });
  });
  test("stale text gives null", () => {
    expect(tickEdit("- abc", 2, true)).toBeNull();
    expect(tickEdit("", 9, true)).toBeNull();
  });
});

describe("previewDelay", () => {
  test("thresholds", () => {
    expect(previewDelay(0)).toBe(300);
    expect(previewDelay(1_000_000)).toBe(300);
    expect(previewDelay(1_000_001)).toBe(1000);
    expect(previewDelay(5_000_000)).toBe(1000);
    expect(previewDelay(5_000_001)).toBeNull();
  });
  test("a slow last render waits for Refresh, whatever the length", () => {
    expect(previewDelay(10, SLOW_RENDER)).toBe(300);
    expect(previewDelay(10, SLOW_RENDER + 1)).toBeNull();
  });
});

describe("source scan", () => {
  test("no HTML-parsing APIs in Notes", () => {
    const banned = [
      "innerHTML",
      "outerHTML",
      "insertAdjacentHTML",
      "DOMParser",
      "createContextualFragment",
      "document.write",
    ];
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) return walk(p);
        return p.endsWith(".ts") && !p.endsWith(".test.ts") ? [p] : [];
      });
    for (const file of walk(join(import.meta.dir))) {
      const src = readFileSync(file, "utf8");
      for (const word of banned) expect([file, src.includes(word)]).toEqual([file, false]);
    }
  });
});
