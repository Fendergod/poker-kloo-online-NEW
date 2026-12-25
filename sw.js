// Poker KLOO offline assets cache.
// Cache only this project's two assets; never clear shared origin caches.
const CACHE_NAME = 'poker-kloo-offline-assets-v1';

function assetUrls() {
  const base = self.registration.scope;
  return ['pisa.mp3', 'super.png'].map(name => new URL(name, base).href);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(assetUrls());
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const wanted = assetUrls();
  if (!wanted.includes(url.href)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  })());
});
