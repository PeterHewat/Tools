import { describe, expect, test } from "bun:test";
import { isPrecached, siteWorker } from "./site-worker.js";

const file = (path: string, text = path) => ({ path, bytes: new TextEncoder().encode(text) });
const precacheOf = (source: string) =>
  JSON.parse(/const PRECACHE = (.*);/.exec(source)![1]!) as Record<string, string>;
const versionOf = (source: string) => /const VERSION = "(\w+)";/.exec(source)![1];

describe("site worker", () => {
  const files = [
    file("index.html"),
    file("svg/index.html"),
    file("svg/assets/app-1234.js"),
    file("json/index.html"),
    file("manifest.webmanifest"),
    file("404.html"),
    file("sw.js"),
  ];

  test("precaches every app and the index, in one sorted list", () => {
    expect(Object.keys(precacheOf(siteWorker(files)))).toEqual([
      "index.html",
      "json/index.html",
      "manifest.webmanifest",
      "svg/assets/app-1234.js",
      "svg/index.html",
    ]);
  });

  test("each file comes with the start of its SHA-256, to tell what a new build left unchanged", () => {
    const { "index.html": digest } = precacheOf(siteWorker([file("index.html", "abc")]));
    expect(digest).toBe("ba7816bf8f01cfea");
  });

  test("leaves out itself and the not-found page", () => {
    for (const p of ["sw.js", "404.html"]) expect(isPrecached(p)).toBe(false);
    expect(isPrecached("svg/sw.js")).toBe(true);
  });

  test("a change to any file in any app is a new version; order is not", () => {
    const v = versionOf(siteWorker(files));
    expect(versionOf(siteWorker([...files].reverse()))).toBe(v);
    const changed = files.map((f) => (f.path === "json/index.html" ? file(f.path, "new") : f));
    expect(versionOf(siteWorker(changed))).not.toBe(v);
  });

  test("a change to what is left out is not", () => {
    const v = versionOf(siteWorker(files));
    const changed = files.map((f) => (f.path === "404.html" ? file(f.path, "new") : f));
    expect(versionOf(siteWorker(changed))).toBe(v);
  });
});
