// AVENUE GLOBAL: cache static assets for fast repeat launches; refresh them in the background.
const CACHE = "avenue-global-v4";
self.addEventListener("install", event => { self.skipWaiting(); });
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const target = await caches.open(CACHE);
    for (const key of keys.filter(name => name === "gd-v3" || name.startsWith("avenue-global-"))) {
      const source = await caches.open(key);
      for (const request of await source.keys()) {
        if (!(await target.match(request))) {
          const response = await source.match(request);
          if (response) await target.put(request, response);
        }
      }
    }
    await Promise.all(keys.filter(key => key.startsWith("avenue-global-") && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    const refresh = fetch(request).then(response => {
      if (response && response.ok) caches.open(CACHE).then(cache => cache.put(request, response.clone())).catch(() => {});
      return response;
    });
    event.respondWith(refresh.catch(async () => (await caches.match(request)) || (await caches.match(new URL("./", self.location).href)) || Response.error()));
    return;
  }

  const refresh = fetch(request).then(response => {
    if (response && (response.ok || response.type === "opaque")) {
      caches.open(CACHE).then(cache => cache.put(request, response.clone())).catch(() => {});
    }
    return response;
  });
  event.waitUntil(refresh.then(() => undefined).catch(() => undefined));
  event.respondWith(caches.match(request).then(cached => cached || refresh).catch(() => refresh));
});
