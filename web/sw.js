const scope = new URL(self.registration.scope);
const cacheName = "link-to-game.shortcuts:" + scope.pathname;

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.searchParams.has("app")) return;
  if (!["manifest.webmanifest", "icons/app-192.png", "icons/app-512.png"]
    .some((path) => url.pathname === scope.pathname + path)) return;

  event.respondWith(caches.open(cacheName).then(async (cache) => {
    return await cache.match(request) || new Response(null, { status: 404 });
  }));
});
