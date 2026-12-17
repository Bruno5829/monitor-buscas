const CACHE = 'monitor-buscas-v1';
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(['.', 'index.html', 'manifest.webmanifest', 'icon-192.png']))));
self.addEventListener('fetch', e => {
  if (e.request.url.includes('/api/')) return; // dados sempre da rede
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
