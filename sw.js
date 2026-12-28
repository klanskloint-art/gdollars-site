// AVENUE GLOBAL — cache reset release. Always prefer the live site over stale storefront files.
const CACHE = "avenue-global-v105";
const LEGACY_PREFIXES = ["madison-co-", "avenue-global-", "workbox-"];

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key !== CACHE && LEGACY_PREFIXES.some(prefix => key.startsWith(prefix)))
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for every same-origin request. Cache is only an offline fallback.
  const live = fetch(new Request(request, { cache: "no-store" })).then(response => {
    if (response && response.ok && response.type !== "opaque") {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
    }
    return response;
  });

  event.respondWith(live.catch(async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(request)) || Response.error();
  }));
});
