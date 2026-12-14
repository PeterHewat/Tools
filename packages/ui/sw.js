/**
 * The site's service worker: one, at the site root, for the index and every app.
 *
 * The site build (src/site-worker.ts) prepends two constants: `VERSION`, a hash of the whole
 * build, and `PRECACHE`, every file in it (relative to the worker). A new deploy therefore ships
 * a byte-different worker and the browser installs it. The build before it stays cached for tabs
 * still open on it, which go on asking for its parts after the deploy took them off the server;
 * anything older is dropped.
 *
 * Its caches are named `tools:<scope>:<version>`, oldest first as the browser lists them.
 */
/* global VERSION, PRECACHE */

const CACHE = `tools:${self.registration.scope}:${VERSION}`;
const OWNED = new Set(PRECACHE.map((p) => new URL(p, self.registration.scope).href));

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Past the HTTP cache: Pages lets a browser keep a file ten minutes, and a new build must
      // not precache the previous one's index.html (naming scripts that are gone) or demos.
      .then((cache) => cache.addAll([...OWNED].map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        const before = keys.filter((k) => k.startsWith("tools:") && k !== CACHE);
        return Promise.all(before.slice(0, -1).map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim())
  );
});

/**
 * The precached file a request is for, or null. A folder is its index.html, and the query and
 * hash do not count: `svg/`, `svg/?x=1` and `svg/index.html` are one page.
 */
function ownKey(req) {
  const url = new URL(req.url);
  url.search = "";
  url.hash = "";
  const href = url.href.endsWith("/") ? `${url.href}index.html` : url.href;
  return OWNED.has(href) ? href : null;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const key = ownKey(req);
  if (!key) {
    // A part of the build before this one, for a tab opened before the deploy.
    if (req.mode !== "navigate" && req.url.startsWith(self.registration.scope))
      event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
    return;
  }

  if (req.mode === "navigate") {
    // Online, the page is always fresh, asking past the ten minutes Pages lets a browser keep it:
    // an old page would name scripts that are gone. Offline, the precached copy of this build.
    event.respondWith(
      fetch(req, { cache: "no-cache" }).catch(() => cached(key).then((hit) => hit ?? offline()))
    );
    return;
  }
  // Everything else in the build is content-hashed or versioned with the worker: cache first.
  event.respondWith(cached(key).then((hit) => hit ?? fetch(req)));
});

/** From this build's own cache: the one before holds the same names with older bytes. */
const cached = (key) => caches.open(CACHE).then((cache) => cache.match(key));

function offline() {
  return new Response("Offline", { status: 503, statusText: "Offline" });
}
