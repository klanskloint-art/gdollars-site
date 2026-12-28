// Madison & Co storefront service worker.
const CACHE = "madison-clean-v114";
const PREFIX = "madison-clean-v";
const LEGACY_PREFIXES = ["avenue-", "madison-", "gdollars-"];

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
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

  const refresh = fetch(request, { cache: "no-store" }).then(response => {
    if (response && response.ok && response.type !== "opaque") {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
    }
    return response;
  });

  // Always prefer the newest HTML, JavaScript and CSS. A stale script can keep
  // the old loading screen visible even after a release has been published.
  const freshFirst = request.mode === "navigate" ||
    request.destination === "script" ||
    request.destination === "style" ||
    /\\.(?:js|css)(?:\\?|$)/i.test(url.pathname + url.search);

  if (freshFirst) {
    event.respondWith(refresh.catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(request)) ||
        (request.mode === "navigate" ? (await cache.match(new URL("./", self.location).href)) : null) ||
        Response.error();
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
