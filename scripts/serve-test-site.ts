/**
 * A bounded Playwright-owned static host. A browser with the `next-deploy` cookie is served a
 * second deploy, made in memory, so an update can be tested while other tests use the first. One
 * with the `stalled-pages` cookie never gets an answer for a page, as on a connection that hangs.
 */
import { extname } from "node:path";
import { readTree, siteWorker } from "@tools/ui/site-worker";
import { siteBase } from "../packages/catalog/src/site.ts";

const files = new Map(readTree("dist").map(({ path, bytes }) => [path, bytes]));
const nextDeploy = deployAfter(files);
const base = siteBase();
const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

/** The same site built again: a mark in every page, and the service worker that goes with it. */
function deployAfter(site: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const encoder = new TextEncoder();
  const next = new Map(site);
  for (const [path, bytes] of next)
    if (path.endsWith("index.html"))
      next.set(
        path,
        encoder.encode(
          new TextDecoder()
            .decode(bytes)
            .replace("</body>", '<span hidden id="updated-build"></span></body>')
        )
      );
  next.set(
    "sw.js",
    encoder.encode(siteWorker([...next].map(([path, bytes]) => ({ path, bytes }))))
  );
  return next;
}

Bun.serve({
  hostname: "127.0.0.1",
  port: 5171,
  // Longer than any test: a stalled page stays stalled rather than failing.
  idleTimeout: 240,
  fetch(req) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith(base) || req.method !== "GET")
      return new Response(null, { status: 404 });
    let path = decodeURIComponent(url.pathname.slice(base.length));
    if (!path || path.endsWith("/")) path += "index.html";
    const cookies = req.headers.get("cookie") ?? "";
    if (cookies.includes("stalled-pages=1") && path.endsWith(".html"))
      return new Promise<Response>(() => {});
    const site = cookies.includes("next-deploy=1") ? nextDeploy : files;
    const bytes = site.get(path);
    return bytes
      ? new Response(new Uint8Array(bytes), {
          headers: {
            "Content-Type": types[extname(path)] ?? "application/octet-stream",
            "Cache-Control": "no-store",
          },
        })
      : new Response(null, { status: 404 });
  },
});
