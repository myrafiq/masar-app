// Offline: the whole app is cached. Network first, so an update reaches visitors at once.
const C = 'masar-3', FILES = ['./', 'index.html', 'style.css', 'fonts.css', 'fonts/alexandria-arabic-wght-normal.woff2', 'fonts/alexandria-latin-wght-normal.woff2', 'app.js', 'api.js', 'core.js', 'data.js', 'stories.js', 'info.js', 'i18n.js', 'art.js', 'photos.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(C).then((c) => c.put(e.request, copy))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
