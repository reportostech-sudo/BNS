const VERSION = 'nirman-field-__FRONTEND_VERSION__';
const SHELL = /* FRONTEND_ASSETS */ [];
const paths = new Set(SHELL);
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('nirman-field-') && key !== VERSION) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const path = url.pathname === '/index.html' ? '/' : url.pathname;
  if (!paths.has(path)) return;
  event.respondWith(
    (async () => {
      try {
        return await fetch(request, { cache: 'no-cache' });
      } catch {
        const cache = await caches.open(VERSION);
        return (
          (await cache.match(path)) ||
          new Response('', { status: 503, statusText: 'Offline asset unavailable' })
        );
      }
    })(),
  );
});
