// AVENUE GLOBAL: cache static assets for fast repeat launches; refresh them in the background.
const CACHE = "avenue-global-v4";
self.addEventListener("install", event => { self.skipWaiting(); });
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("avenue-global-") && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // HTML always checks the network first so new releases appear immediately.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const copy = fresh.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
        return fresh;
      } catch (error) {
        return (await caches.match(request)) || (await caches.match(new URL("./", self.location).href)) || Response.error();
      }
    })());
    return;
  }

  // JS, CSS, images and data: serve cached copy instantly, refresh cache silently.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    const refresh = fetch(request).then(response => {
      if (response && (response.ok || response.type === "opaque")) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    }).catch(() => null);
    if (cached) {
      event.waitUntil(refresh.then(() => undefined));
      return cached;
    }
    return (await refresh) || Response.error();
  })());
});
