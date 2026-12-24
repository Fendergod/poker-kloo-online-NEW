const PREFIX = 'poker-kloo-web-offline-';
const CACHE = PREFIX + 'v56';
const ASSETS = ['./', './BOOKOSB.TTF', './IMPACT.TTF', './Zastavka.png', './exit.mp3', './fanfare.mp3', './icon-512.png', './index.html', './intro.mp3', './ios.html', './manifest.json', './mobile.html', './splash.png', './splash_port.png', './splash_port_21.png', './tablet.html', './wow.mp3', '../online/winner-red.jpg', '../online/winner-blue.jpg', './icons/btn_0_0.png', './icons/btn_0_1.png', './icons/btn_0_2.png', './icons/btn_1_0.png', './icons/btn_1_1.png', './icons/btn_1_2.png', './icons/btn_2_0.png', './icons/btn_2_1.png', './icons/btn_2_2.png', './icons/btn_3_0.png', './icons/btn_3_1.png', './icons/btn_3_2.png', './icons/btn_4_0.png', './icons/btn_4_1.png', './icons/btn_4_2.png', './icons/btn_5_0.png', './icons/btn_5_2.png', './icons/btn_dice1.png', './icons/btn_dice2.png', './icons/btn_dice3.png', './icons/btn_down.png', './icons/btn_power.png', './icons/btn_up.png', './icons/left_full.png', './icons/left_full2.png', './icons/port_exit.png', './icons/port_exit1.png', './icons/port_kbd.png', './icons/port_reset.png', './icons/port_reset1.png', './icons/port_round1.png', './icons/port_round2.png', './icons/port_round3.png', './icons/rules_port.png', './icons/youtube-author.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(cache =>
      Promise.allSettled(
        ASSETS.map(url =>
          fetch(url, { cache: 'no-cache' })
            .then(res => { if (res && res.ok) return cache.put(url, res); })
            .catch(() => {})
        )
      )
    )
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (res && res.ok && e.request.url.startsWith(self.location.origin)) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      }).catch(() => {
        if (e.request.mode === 'navigate') return caches.match('./index.html');
      });
    })
  );
});
