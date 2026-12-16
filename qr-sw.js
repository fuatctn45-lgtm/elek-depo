// Legacy root-scoped qr-sw.js self-cleanup worker.
// Operator QR now runs its own isolated Service Worker at ./qr/sw.js (scope: ./qr/).
// This worker automatically removes old root-scoped QR caches and unregisters itself
// so it never conflicts with the main Depot PWA.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('depo-qr-app-')).map(k => caches.delete(k))))
      .then(() => self.registration.unregister())
      .catch(() => {})
  );
});
