// Poker KLOO ONLINE service worker
// Важно: Cache Storage общий для всех проектов одного origin.
// Этот онлайн-проект не удаляет кэши других приложений.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  // Не вызываем caches.keys()/caches.delete(): офлайн-кэши соседних
  // GitHub Pages проектов должны оставаться нетронутыми.
  event.waitUntil(self.clients.claim());
});
