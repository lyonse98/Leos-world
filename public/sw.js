// Miles service worker (Dec 10, 2026 — route background render).
//
// Two jobs, deliberately narrow:
//   1. Web Push: show "Your route is ready" and deep-link the
//      tap to /?episode=<id>, where the app pre-loads the
//      episode into Cache Storage.
//   2. Cache-first serving for tts-audio bucket files the app
//      pre-loaded, so a pre-loaded route drive needs no
//      network. Everything else — the app shell, APIs, pages —
//      passes straight through to the network untouched; this
//      worker must never serve a stale app.

const EPISODE_CACHE = 'miles-route-episodes-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const title = payload.title || 'Your route is ready';
  const options = {
    body: payload.body || 'Miles recorded your route. Tap to pre-load it.',
    icon: '/miles-icon-192.png',
    badge: '/miles-icon-192.png',
    tag: payload.episodeId ? `route-episode-${payload.episodeId}` : 'route-episode',
    data: { url: payload.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  // Only pre-loaded bucket audio is cache-first. Range
  // requests (Safari audio seeking) bypass the cache — the
  // cached full file answers ordinary GETs; a range ask goes
  // to the network rather than risk a malformed partial.
  const isBucketAudio =
    url.pathname.includes('/storage/v1/object/public/tts-audio/') && !req.headers.has('range');
  if (!isBucketAudio) return;
  event.respondWith(
    caches.open(EPISODE_CACHE).then(async cache => {
      const hit = await cache.match(req.url);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req.url, res.clone());
      return res;
    }),
  );
});
