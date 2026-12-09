import { describe, expect, test } from "bun:test";
import {
  decodeEntities,
  decodeEscapes,
  decodeInline,
  headingSlug,
  imageSource,
  safeHref,
} from "./links.js";

describe("safeHref", () => {
  test("refuses anything that is not http, https, mailto or a fragment", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:x",
      "  javascript:x",
      "java&#115;cript:x",
      "java&#x73;cript:x",
      "jav\tascript:x",
      "java\u0000script:x",
      "java\nscript:x",
      "java script:x",
      "<javascript:x>",
      "data:text/html,x",
      "file:///etc/passwd",
      "vbscript:x",
      "./a.md",
      "a.md",
      "//evil.example",
      "",
      "https://",
      "https:x",
      "http:/x",
      "https:\\\\x",
      "&amp;#106;avascript:x",
    ]) {
      expect(safeHref(bad)).toBeNull();
    }
  });

  test("returns the checked string itself", () => {
    expect(safeHref("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c");
    expect(safeHref("mailto:a@b.c")).toBe("mailto:a@b.c");
    expect(safeHref("http://example.com")).toBe("http://example.com");
    expect(safeHref("#frag")).toBe("#frag");
    expect(safeHref("https://example.com/&amp;")).toBe("https://example.com/&");
    expect(safeHref("<https://example.com/a>")).toBe("https://example.com/a");
    expect(safeHref("  https://example.com  ")).toBe("https://example.com");
  });

  test("an escaped ampersand stays literal", () => {
    expect(safeHref("https://example.com/\\&amp;")).toBe("https://example.com/&amp;");
  });
});

describe("imageSource", () => {
  test("inline images are always shown", () => {
    const src = "data:image/png;base64,AAAA";
    expect(imageSource(src, false)).toEqual({ kind: "inline", src });
    expect(imageSource(src, true)).toEqual({ kind: "inline", src });
    expect(imageSource("data:image/webp,AAAA", false).kind).toBe("inline");
  });

  test("SVG and other data URLs are not images", () => {
    expect(imageSource("data:image/svg+xml,<svg/>", true)).toEqual({ kind: "none" });
    expect(imageSource("data:text/html,x", true)).toEqual({ kind: "none" });
  });

  test("web images follow the setting", () => {
    const src = "https://i.example/x.png";
    expect(imageSource(src, true)).toEqual({ kind: "web", src, host: "i.example" });
    expect(imageSource(src, false)).toEqual({ kind: "blocked", href: src, host: "i.example" });
  });

  test("everything else is none", () => {
    expect(imageSource("javascript:alert(1)", true)).toEqual({ kind: "none" });
    expect(imageSource("https:x.png", true)).toEqual({ kind: "none" });
    expect(imageSource("http:/x.png", true)).toEqual({ kind: "none" });
    expect(imageSource("pic.png", true)).toEqual({ kind: "none" });
    expect(imageSource("java\tscript:x", true)).toEqual({ kind: "none" });
  });
});

describe("decodeEntities", () => {
  test("decodes numeric and listed named entities", () => {
    expect(decodeEntities("&copy; &bogus; &#233; &#0;")).toBe("© &bogus; é �");
    expect(decodeEntities("&#xE9;&#XE9;")).toBe("éé");
    expect(decodeEntities("&amp;&lt;&gt;&quot;&apos;&nbsp;")).toBe("&<>\"' ");
    expect(decodeEntities("&#xD800; &#1114112;")).toBe("� �");
    expect(decodeEntities("&amp")).toBe("&amp");
    expect(decodeEntities("&AMP;")).toBe("&AMP;");
  });
});

describe("decodeInline", () => {
  test("decodes in one pass", () => {
    expect(decodeEntities("&amp;#106;")).toBe("&#106;");
    expect(decodeInline("\\&amp;")).toBe("&amp;");
    expect(decodeInline("&amp;#106;")).toBe("&#106;");
    expect(decodeInline("a\\*&copy;")).toBe("a*©");
  });
});

describe("decodeEscapes", () => {
  test("unescapes ASCII punctuation only", () => {
    expect(decodeEscapes("a\\*b\\_c\\\\d")).toBe("a*b_c\\d");
    expect(decodeEscapes("a\\bc")).toBe("a\\bc");
  });
});

describe("headingSlug", () => {
  test("slugs like GitHub", () => {
    const taken = new Map<string, number>();
    expect(headingSlug("Hello, World!", taken)).toBe("hello-world");
    expect(headingSlug("Hello, World!", taken)).toBe("hello-world-1");
    expect(headingSlug("Hello, World!", taken)).toBe("hello-world-2");
    expect(headingSlug("Ça va", taken)).toBe("ça-va");
    expect(headingSlug("a_b-c", taken)).toBe("a_b-c");
  });
});
