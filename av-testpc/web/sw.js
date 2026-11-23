// ---- Offline: het dashboard komt van de testpc zelf, dus dit dient enkel om snel te openen.
// API-verzoeken gaan nooit via de cache.
const CACHE = 'avtest-0.1.0';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'fonts/inter.woff2', 'fonts/jetbrains-mono.woff2',
  'lib/preact-htm.js', 'js/app.js', 'js/shell.js', 'js/api.js', 'js/ui.js', 'js/graphics.js', 'js/icon-data.js',
  'js/screens/home.js', 'js/screens/display.js', 'js/screens/audio.js', 'js/screens/network.js', 'js/screens/dante.js',
  'js/screens/media.js', 'js/screens/system.js', 'js/screens/report.js', 'img/icon-192.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' })
    .then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
