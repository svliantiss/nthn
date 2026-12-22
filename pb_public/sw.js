/* Offline shell for the notes PWA. API and admin routes are never cached. */

const CACHE_VERSION = "notes-shell-v10";
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./vendor/pocketbase.es.mjs",
  "./vendor/idb-keyval.js",
  "./icons/apple-touch-icon.png?v=2",
  "./icons/icon-192.png?v=2",
  "./icons/icon-512.png?v=2",
  "./icons/icon-maskable-512.png?v=2",
  "./icons/favicon.svg?v=2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // Bypass the HTTP cache so a new worker never precaches an old shell.
      await cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name.startsWith("notes-shell-") && name !== CACHE_VERSION).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

function isPrivatePath(url) {
  return url.pathname.startsWith("/api/") || url.pathname === "/api" || url.pathname.startsWith("/_/") || url.pathname === "/_";
}

async function cacheShellResponse(response) {
  if (!response || !response.ok) return;
  const cache = await caches.open(CACHE_VERSION);
  await Promise.all([
    cache.put("./index.html", response.clone()),
    cache.put("./", response.clone()),
  ]);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isPrivatePath(url)) return;

  // Navigations: online gets the current shell; offline falls back to the
  // last copy we saw. Only the app shell is ever served for a navigation.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok) await cacheShellResponse(response.clone());
          return response;
        } catch {
          const cache = await caches.open(CACHE_VERSION);
          const fallback = (await cache.match("./index.html")) || (await cache.match("./"));
          if (fallback) return fallback;
          return new Response("Offline and the app shell has not been cached yet.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      })(),
    );
    return;
  }

  // Same-origin static assets: cache first, then network. Inventory is fixed
  // and precached at install; any other successful static GET is cached for
  // later offline use.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === "basic") {
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        // A missing static file should fail as a missing static file rather
        // than masquerading as the HTML shell.
        if (request.destination === "document") {
          const fallback = await cache.match("./index.html");
          if (fallback) return fallback;
        }
        throw error;
      }
    })(),
  );
});
