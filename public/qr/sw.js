const CACHE_PREFIX = 'elkdepo-qr-cache-';
const CACHE_NAME = 'elkdepo-qr-cache-v5';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json?v=2',
  './qr-icon.svg?v=2',
  './qr-icon-192.png?v=2',
  './qr-icon-512.png?v=2',
  './qr-icon-maskable-512.png?v=2',
  './qr-apple-touch-icon.png?v=2'
];

function fetchWithTimeout(req, ms = 4000) {
  if (typeof AbortController === 'undefined') return fetch(req);
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(id));
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(CORE_ASSETS.map(url => cache.add(url)))
    )
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept Google Apps Script or API calls
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com') || url.pathname.startsWith('/api/')) {
    return;
  }

  // Cache-first for fonts and jsQR CDN library so QR decoding works offline
  if (
    url.hostname.includes('cdn.jsdelivr.net') ||
    url.hostname.includes('unpkg.com') ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com')
  ) {
    event.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy));
          }
          return res;
        }).catch(() => cached);
      })
    );
    return;
  }

  // Only handle same-origin requests strictly inside the /qr/ scope
  const scopeUrl = new URL('./', self.registration.scope);
  if (url.origin === self.location.origin && url.pathname.startsWith(scopeUrl.pathname)) {
    const isNav = req.mode === 'navigate';
    event.respondWith(
      (isNav ? fetchWithTimeout(req, 4000) : fetch(req)).then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(isNav ? './index.html' : req, copy));
          return res;
        }
        if (isNav) {
          return caches.match('./index.html').then(cached => cached || res);
        }
        return res;
      }).catch(() =>
        caches.match(req, { ignoreSearch: true }).then(cached => cached || (isNav ? caches.match('./index.html') : undefined))
      )
    );
  }
});
