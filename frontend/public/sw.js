// Vidalune service worker. It only does one thing: when the server cannot be reached, opening Vidalune
// shows a short "not reachable" page (which tries again by itself) instead of the browser's own error,
// or that of a proxy in front of the server (502, 503, 504: an update, a restart). Nothing else is
// cached — pages, the API, artwork and video always come straight from the server.
const CACHE = 'vidalune-offline-v2';
const OFFLINE = '/offline.html';
const OFFLINE_SCRIPT = '/offline.js';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([OFFLINE, OFFLINE_SCRIPT].map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** From the server, or else (away, or a proxy that says so) the page kept for that. */
async function orKept(request, kept) {
  const response = await fetch(request).catch(() => null);
  if (response && (response.status < 502 || response.status > 504)) return response;
  return (await caches.match(kept)) ?? response ?? Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const { pathname, origin } = new URL(request.url);
  if (origin !== self.location.origin) return;
  if (pathname === OFFLINE_SCRIPT) return event.respondWith(orKept(request, OFFLINE_SCRIPT));
  if (request.mode !== 'navigate' || pathname.startsWith('/api/')) return;
  event.respondWith(orKept(request, OFFLINE));
});
