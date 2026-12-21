/**
 * The site's service worker: one, at the site root, for the index and every app.
 *
 * The site build (src/site-worker.ts) prepends two constants: `VERSION`, a hash of the whole
 * build, and `PRECACHE`, every file in it (relative to the worker) with the start of its SHA-256. A
 * new deploy therefore ships a byte-different worker and the browser installs it, downloading only
 * the files whose bytes changed. The build before it stays cached for tabs
 * still open on it, which go on asking for its parts after the deploy took them off the server;
 * anything older is dropped.
 *
 * Its caches are named `tools:<scope>:<version>`, oldest first as the browser lists them.
 */
/* global VERSION, PRECACHE */

const SITE = `tools:${self.registration.scope}:`;
const CACHE = SITE + VERSION;
/** Each file's address, and the digest its bytes should have. */
const OWNED = new Map(
  Object.entries(PRECACHE).map(([path, digest]) => [
    new URL(path, self.registration.scope).href,
    digest,
  ])
);

/** How long a page waits for the network before the copy kept here is shown, in milliseconds. */
const PAGE_WAIT = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

/** Fills this build's cache: from the caches of builds before it where it can, else the network. */
async function precache() {
  const names = (await caches.keys()).filter((name) => name.startsWith(SITE));
  const before = await Promise.all(names.map((name) => caches.open(name)));
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(
      [...OWNED].map(async ([url, digest]) => {
        await cache.put(url, (await unchanged(before, url, digest)) ?? (await download(url)));
      })
    );
  } catch (error) {
    // Left half full, it would pass for the build before when a later one is installed.
    await caches.delete(CACHE);
    throw error;
  }
}

/** The file as an earlier build's cache holds it, if its bytes are the ones this build has. */
async function unchanged(before, url, digest) {
  for (const cache of before) {
    const hit = await cache.match(url);
    if (hit && (await digestOf(hit.clone())) === digest) return hit;
  }
  return null;
}

async function digestOf(response) {
  const hash = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
  const start = new Uint8Array(hash).subarray(0, 8);
  return Array.from(start, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Past the HTTP cache: Pages lets a browser keep a file ten minutes, and a new build must not
 * precache the previous one's index.html (naming scripts that are gone) or demos.
 */
async function download(url) {
  const response = await fetch(new Request(url, { cache: "reload" }));
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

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
    // an old page would name scripts that are gone. Offline, or when the network is too slow to
    // answer, the precached copy of this build, whose scripts are precached with it.
    event.respondWith(freshPage(req, key));
    return;
  }
  // Everything else in the build is content-hashed or versioned with the worker: cache first.
  event.respondWith(cached(key).then((hit) => hit ?? fetch(req)));
});

async function freshPage(req, key) {
  const network = fetch(req, { cache: "no-cache" });
  const late = new Promise((resolve) => setTimeout(resolve, PAGE_WAIT))
    .then(() => cached(key))
    .then((hit) => hit ?? network);
  try {
    return await Promise.race([network, late]);
  } catch {
    return (await cached(key)) ?? offline();
  }
}

/** From this build's own cache: the one before holds the same names with older bytes. */
const cached = (key) => caches.open(CACHE).then((cache) => cache.match(key));

function offline() {
  return new Response("Offline", { status: 503, statusText: "Offline" });
}
