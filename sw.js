// 改版時把版本號加一，手機下次開啟就會換成新版。
const CACHE = 'ledger-v50';
const FILES = ['./', 'index.html', 'style.css', 'icons.js', 'logic.js', 'sync.js', 'app.js', 'manifest.webmanifest', 'icon-cub-180.png', 'icon-cub-192.png', 'icon-cub-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // 只清自己的舊快取，同網域可能還有別的網站。
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('ledger-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).pathname.startsWith('/api/')) return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(e.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(e.request)));
});
