// AVENUE GLOBAL: serve already-cached app assets immediately on repeat launches.
const CACHE = "avenue-global-v95";
self.addEventListener("install", event => { self.skipWaiting(); });
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  // Stale-while-revalidate: show cached HTML/assets instantly, refresh them in the background.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    const refresh = fetch(request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    });
    if (cached) {
      event.waitUntil(refresh.then(() => {}).catch(() => {}));
      return cached;
    }
    try { return await refresh; }
    catch (error) {
      if (request.mode === "navigate") {
        const fallback = await caches.match(new URL("./", self.location).href);
        return fallback || Response.error();
      }
      return Response.error();
    }
  })());
});
