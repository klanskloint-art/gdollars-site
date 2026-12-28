// Madison & Co storefront service worker.
const CACHE = "madison-clean-v118";
const PREFIX = "madison-clean-v";
const LEGACY_PREFIXES = ["avenue-", "madison-", "gdollars-"];

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const nextCache = await caches.open(CACHE);
    // Preserve every previously cached storefront asset, not only the feed.
    // This prevents blank screens while the new release refreshes in the background.
    for (const key of keys.filter(name => (name.startsWith(PREFIX) && name !== CACHE) || LEGACY_PREFIXES.some(prefix => name.toLowerCase().startsWith(prefix)))) {
      const oldCache = await caches.open(key);
      const requests = await oldCache.keys();
      for (const request of requests) {
        if (new URL(request.url).origin !== self.location.origin) continue;
        const response = await oldCache.match(request);
        if (response && !(await nextCache.match(request))) await nextCache.put(request, response);
      }
    }
    await Promise.all(keys.filter(key => (key.startsWith(PREFIX) && key !== CACHE) || LEGACY_PREFIXES.some(prefix => key.toLowerCase().startsWith(prefix))).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  const cacheable = caches.open(CACHE);
  const refresh = fetch(request, { cache: "no-store" }).then(response => {
    if (response && response.ok && response.type !== "opaque") {
      const copy = response.clone();
      cacheable.then(cache => cache.put(request, copy)).catch(() => {});
    }
    return response;
  });

  // The imported catalogue is large. Serve the last complete cached copy
  // immediately, while quietly refreshing it for the next visit.
  const isFeed = /(?:^|\/)data\/feed\.js(?:\?|$)/i.test(url.pathname + url.search);
  if (isFeed) {
    event.respondWith((async () => {
      const cache = await cacheable;
      const cached = await cache.match(request);
      if (cached) {
        event.waitUntil(refresh.catch(() => {}));
        return cached;
      }
      return refresh.catch(async () => (await cache.match(request)) || Response.error());
    })());
    return;
  }

  // Keep HTML, app code and styles fresh so published fixes are picked up.
  const freshFirst = request.mode === "navigate" ||
    request.destination === "script" ||
    request.destination === "style" ||
    /\.(?:js|css)(?:\?|$)/i.test(url.pathname + url.search);

  if (freshFirst) {
    event.respondWith((async () => {
      const cache = await cacheable;
      const cached = await cache.match(request) ||
        (request.mode === "navigate" ? await cache.match(new URL("./", self.location).href) : null);
      if (cached) {
        event.waitUntil(refresh.catch(() => {}));
        return cached;
      }
      return refresh.catch(async () => {
        const fallback = await cache.match(request);
        return fallback || Response.error();
      });
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await cacheable;
    const cached = await cache.match(request);
    if (cached) {
      event.waitUntil(refresh.catch(() => {}));
      return cached;
    }
    return refresh.catch(async () => (await cache.match(request)) || Response.error());
  })());
});
