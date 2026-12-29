const CACHE_VERSION = 'pwa-cache-__BUILD_ID__';
// scripts/stamp-sw.mjs replaces this with every page and hashed asset in dist/.
const PRECACHE_URLS = __PRECACHE_URLS__;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(cache => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key !== CACHE_VERSION).map(key => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') {
    return;
  }

  const url = new URL(event.request.url);

  if (event.request.mode === 'navigate') {
    // Open a page from the cache, with no wait for the network. Each build has
    // its own cache with the pages and the files they need, so they always
    // match. After a deploy, sw-register.js finds the new worker and reloads.
    // Do not add pages here: the sign-in handler must come from the network.
    event.respondWith(
      caches.open(CACHE_VERSION)
        .then(cache => cache.match(event.request, { ignoreSearch: true }))
        .then(cached => cached || fetch(event.request))
    );
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then(cached => {
        const networkFetch = fetch(event.request)
          .then(response => {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(event.request, copy));
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
