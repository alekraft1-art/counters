// Counters service worker: caches the app shell so the app works offline.
// Serves from the cache right away and refreshes the cache in the background,
// so a new version shows up the next time the app is opened.
// Bump CACHE when the list of files changes.
const CACHE = 'counters-v1';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './core.js',
  './store.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  const isPage = req.mode === 'navigate';
  const url = isPage ? new URL('./index.html', self.location).href : req.url;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(url, { ignoreSearch: true });
    const refresh = fetch(url, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) cache.put(url, res.clone());
        return res;
      })
      .catch(() => null);
    if (cached) {
      event.waitUntil(refresh);
      return cached;
    }
    return (await refresh) || new Response('Offline', { status: 503, statusText: 'Offline' });
  })());
});
