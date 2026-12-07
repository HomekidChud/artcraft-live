/* BrowseCraft offline shell.
   Only the app and the two shared suite scripts are cached — pages you
   visit in frames are never stored, and cross-origin requests pass through.
   Strategy: cache first, refresh in the background, so a repeat visit
   paints before the network answers. */
const CACHE = 'browsecraft-shell-v2';
const ASSETS = ['./', './index.html', './core.mjs', './icon.svg', './manifest.webmanifest'];
/* Shared suite scripts the page loads from one level up. They are cached so a
   repeat visit does not wait on them, but they stay network-refreshed. */
const SHARED = ['../inspector/inspector.js', '../assistant/widget.js'];

const absolute = (asset) => new URL(asset, self.location.href).pathname;
const SCOPE = new URL('./', self.location.href).pathname;
const CACHED_PATHS = new Set([...ASSETS, ...SHARED].map(absolute));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(
      [...ASSETS, ...SHARED].map((asset) => cache.add(asset).catch(() => null)),
    )).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function revalidate(request) {
  return fetch(request)
    .then((response) => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = request.mode === 'navigate' && url.pathname.startsWith(SCOPE);
  const isCached = CACHED_PATHS.has(url.pathname) || url.pathname === SCOPE;
  if (!isNavigation && !isCached) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreSearch: isNavigation })
      || (isNavigation ? await cache.match(absolute('./index.html')) : null);
    if (cached) {
      event.waitUntil(revalidate(request));
      return cached;
    }
    const fresh = await revalidate(request);
    if (fresh) return fresh;
    return Response.error();
  })());
});
