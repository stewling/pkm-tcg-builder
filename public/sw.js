const STATIC_CACHE = "pkm-tcg-builder-static-v3";
const MEDIA_CACHE = "pkm-tcg-builder-media-v2";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      cache.addAll([
        "/manifest.json",
        "/apple-touch-icon.png",
        "/icon-192.png",
        "/icon-512.png",
        "/icon-maskable-512.png",
        "/icon-192.svg",
        "/card-placeholder.svg",
      ])
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== STATIC_CACHE && k !== MEDIA_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Cache-first ONLY for real raster card artwork served from /api/media/
  // NEVER cache SVG placeholders or redirects!
  if (url.pathname.startsWith("/api/media/")) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        const contentType = response.headers.get("content-type") || "";
        if (
          response.ok &&
          (contentType.startsWith("image/webp") ||
            contentType.startsWith("image/jpeg") ||
            contentType.startsWith("image/png"))
        ) {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // Never cache authenticated dynamic API routes
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // Network-first for HTML/assets with cache fallback
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (
          response.ok &&
          (url.pathname.startsWith("/_next/static/") ||
            url.pathname.endsWith(".svg"))
        ) {
          const clone = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
