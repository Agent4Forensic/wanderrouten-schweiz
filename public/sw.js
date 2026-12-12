/*
 * Service worker of the web version (not used in the desktop app): keeps the app files and the
 * route data on this device so the app also opens without a network after the first visit.
 * - hashed build files (assets/…): cache-first (a new build has new names)
 * - everything else of this site (index.html, data/…): network first, the stored copy only when
 *   the network fails – so new route data is never hidden behind an old copy while online
 * Map tiles are not handled here (own store in src/map/tilecache.ts), other sites never.
 */
const VERSION = "wr-app-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith("wr-app-") && k !== VERSION) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  event.respondWith(path.startsWith("assets/") ? cacheFirst(req) : networkFirst(req));
});
