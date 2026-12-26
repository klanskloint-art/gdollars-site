// AVENUE GLOBAL: serve cached static assets immediately, refresh them in the background.
// This prevents the large product feed from being downloaded on every phone launch.
const CACHE = "madison-co-v95";
self.addEventListener("install", event => { self.skipWaiting(); });
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  const refresh = fetch(request).then(response => {
    if (response && response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
    }
    return response;
  });

  if (request.mode === "navigate") {
    event.respondWith(refresh.catch(async () => {
      const cached = await caches.match(request) || await caches.match(new URL("./", self.location).href);
      return cached || Response.error();
    }));
    return;
  }

  // Use a cached JS/CSS/data response instantly on repeat launches.
  // Revalidate quietly so the next launch receives the newest version.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) {
      event.waitUntil(refresh.catch(() => {}));
      return cached;
    }
    return refresh.catch(async () => (await caches.match(request)) || Response.error());
  })());
});
