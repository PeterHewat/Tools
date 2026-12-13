import { describe, expect, test } from "bun:test";
import { ICONS, iconSvg, withIcons } from "./icons.js";

describe("withIcons", () => {
  test("injects an app sprite and fills its shared icons in the same pass", () => {
    const html = withIcons(
      "<body><!-- tools:icons --></body>",
      '<svg><defs><symbol id="own"><path d="M0 0"/></symbol><symbol id="shared" data-ui-icon="help"></symbol></defs></svg>'
    );
    expect(html).toContain('id="own"');
    expect(html).toContain('id="shared" data-ui-icon="help" viewBox="0 0 24 24"');
    expect(html).not.toContain("<!-- tools:icons -->");
    expect(() => withIcons("<!-- tools:icons -->")).toThrow("app icon sprite");
  });
  test("fills an empty svg, keeping its attributes and adding the viewBox", () => {
    const html = withIcons('<button><svg class="glyph" data-ui-icon="help"></svg></button>');
    expect(html).toBe(
      `<button><svg class="glyph" data-ui-icon="help" viewBox="0 0 24 24">${ICONS.help}</svg></button>`
    );
  });

  test("fills an svg whose closing tag Prettier wrapped", () => {
    const html = withIcons('<span\n  ><svg data-ui-icon="help"></svg\n></span>');
    expect(html).toBe(
      `<span\n  ><svg data-ui-icon="help" viewBox="0 0 24 24">${ICONS.help}</svg></span>`
    );
  });

  test("fills a sprite symbol, and leaves a viewBox it already has", () => {
    const html = withIcons(
      '<symbol id="icon-copy" viewBox="0 0 24 24" data-ui-icon="copy">\n</symbol>'
    );
    expect(html).toBe(
      `<symbol id="icon-copy" viewBox="0 0 24 24" data-ui-icon="copy">${ICONS.copy}</symbol>`
    );
  });

  test("leaves every other svg alone", () => {
    const html = '<svg viewBox="0 0 24 24"><path d="M0 0"/></svg><svg data-ui-icon="x">kept</svg>';
    expect(withIcons(html)).toBe(html);
  });

  test("stays fast on a tag that repeats the attribute many times", () => {
    const html = `<svg${' data-ui-icon=""'.repeat(50_000)}`;
    const start = performance.now();
    expect(withIcons(html)).toBe(html);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test("an unknown icon fails the build", () => {
    expect(() => withIcons('<svg data-ui-icon="nope"></svg>')).toThrow(/Unknown icon "nope"/);
  });

  test("every icon draws in currentColor", () => {
    for (const markup of Object.values(ICONS)) expect(markup).toContain("currentColor");
  });

  test("the sidebar, columns and eye icons draw as svg elements", () => {
    for (const name of ["sidebar", "columns", "eye"] as const) {
      const svg = iconSvg(name);
      expect(svg.tagName.toLowerCase()).toBe("svg");
      expect(svg.children.length).toBeGreaterThan(0);
    }
  });
});
