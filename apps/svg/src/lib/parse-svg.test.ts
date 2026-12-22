import { describe, expect, test } from "bun:test";
import { parserMessage, parseSvg } from "./parse-svg.js";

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

describe("the reason a file cannot be read", () => {
  const message = (html: string) => {
    const err = document.createElement("div");
    err.innerHTML = html;
    return parserMessage(err);
  };

  test("is the error alone, without the headings Chromium and Safari put round it", () => {
    const page = (error: string) =>
      `<h3>This page contains the following errors:</h3><div>${error}</div><h3>Below is a rendering of the page up to the first error.</h3>`;
    expect(message(page("error on line 1 at column 1: Start tag expected, '&lt;' not found"))).toBe(
      "error on line 1 at column 1: Start tag expected, '<' not found"
    );
    expect(message(page("error on line 3 at column 7: Tag mismatch: g line 2 and svg\n"))).toBe(
      "error on line 3 at column 7: Tag mismatch: g line 2 and svg"
    );
  });

  test("is put together from Firefox's lines", () => {
    expect(
      message(
        "XML Parsing Error: mismatched tag. Expected: &lt;/g&gt;.\nLocation: about:blank\nLine Number 3, Column 3:<sourcetext>&lt;/svg&gt;\n--^</sourcetext>"
      )
    ).toBe("error on line 3 at column 3: mismatched tag. Expected: </g>.");
  });

  test("falls back when the browser gives none", () => {
    expect(message("something else")).toBe("Invalid SVG");
  });
});
