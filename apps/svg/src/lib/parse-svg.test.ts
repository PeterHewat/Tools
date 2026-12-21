import { describe, expect, test } from "bun:test";
import { parseSvg } from "./parse-svg.js";

describe("parseSvg", () => {
  test("reads past a DOCTYPE that only names the SVG DTD", () => {
    const doc = parseSvg(
      '<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN"\n' +
        ' "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' +
        '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1"/></svg>'
    );
    expect(doc.doctype).toBeNull();
    expect(doc.querySelector("rect")?.getAttribute("width")).toBe("1");
  });

  test("refuses a DOCTYPE put together by taking another one out", () => {
    const spliced = `<!DOC<!DOCTYPE a>TYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg"/>`;
    expect(() => parseSvg(spliced)).toThrow("DOCTYPE");
    const second = `<!DOCTYPE svg><!DOCTYPE svg [ ]><svg xmlns="http://www.w3.org/2000/svg"/>`;
    expect(() => parseSvg(second)).toThrow("DOCTYPE");
  });

  test("refuses a DOCTYPE that can declare entities", () => {
    const bomb = `<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>`;
    expect(() => parseSvg(bomb)).toThrow("DOCTYPE");
  });

  test("reports markup that does not parse", () => {
    expect(() => parseSvg("<svg")).toThrow();
  });

  test("returns the document", () => {
    const doc = parseSvg(`<svg xmlns="http://www.w3.org/2000/svg"><rect width="1"/></svg>`);
    expect(doc.querySelector("rect")?.getAttribute("width")).toBe("1");
  });
});
