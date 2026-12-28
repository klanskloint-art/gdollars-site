// Madison & Co storefront service worker.
// Keep cache versions isolated so stale CSS/JS from an older release cannot win.
const CACHE = "madison-co-v105";
const PREFIX = "madison-co-v";

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  const refresh = fetch(request, { cache: "no-store" }).then(response => {
    if (response && response.ok && response.type !== "opaque") {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
    }
    return response;
  });

  if (request.mode === "navigate") {
    event.respondWith(refresh.catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(request)) || (await cache.match(new URL("./", self.location).href)) || Response.error();
    }));
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) {
      event.waitUntil(refresh.catch(() => {}));
      return cached;
    }
    return refresh.catch(async () => (await cache.match(request)) || Response.error());
  })());
});
