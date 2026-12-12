const CACHE_NAME = 'rupaglow-salon-site-v1';
const HERO_IMAGE = './images/studio-hero.jpg';
const APP_SCOPE = self.registration.scope;
const SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './site-config.json',
  './manifest.webmanifest',
  './site-icon.svg',
  HERO_IMAGE,
].filter(Boolean).map((path) => new URL(path, APP_SCOPE).href);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_FILES);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith('rupaglow-salon-site-') && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  const scopePath = new URL(APP_SCOPE).pathname;
  if (request.method !== 'GET' || requestUrl.origin !== self.location.origin || !requestUrl.pathname.startsWith(scopePath)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate') return cache.match(new URL('./index.html', APP_SCOPE));
      return Response.error();
    }
  })());
});
