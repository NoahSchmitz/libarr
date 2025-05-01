
var staticCacheName = "django-pwa-v" + new Date().getTime();
var filesToCache = [
  '/offline/',
  '/static/css/django-pwa-app.css',
  '/static/images/icons/icon-72x72.png',
  '/static/images/icons/icon-96x96.png',
  '/static/images/icons/icon-128x128.png',
  '/static/images/icons/icon-144x144.png',
  '/static/images/icons/icon-152x152.png',
  '/static/images/icons/icon-192x192.png',
  '/static/images/icons/icon-384x384.png',
  '/static/images/icons/icon-512x512.png',
  '/static/images/icons/splash-640x1136.png',
  '/static/images/icons/splash-750x1334.png',
  '/static/images/icons/splash-1242x2208.png',
  '/static/images/icons/splash-1125x2436.png',
  '/static/images/icons/splash-828x1792.png',
  '/static/images/icons/splash-1242x2688.png',
  '/static/images/icons/splash-1536x2048.png',
  '/static/images/icons/splash-1668x2224.png',
  '/static/images/icons/splash-1668x2388.png',
  '/static/images/icons/splash-2048x2732.png'
];

// Cache on install
self.addEventListener("install", event => {
  this.skipWaiting();
  event.waitUntil(
    caches.open(staticCacheName)
      .then(cache => {
        return cache.addAll(filesToCache);
      })
  )
});

// Clear cache on activate
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames
          .filter(cacheName => (cacheName.startsWith("django-pwa-")))
          .filter(cacheName => (cacheName !== staticCacheName))
          .map(cacheName => caches.delete(cacheName))
      );
    })
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;

  // Handle HTML requests with network-first strategy
  if (req.destination === 'document') {
    event.respondWith((async () => {
      try {
        const netResponse = await fetch(req);
        // If the response is successful, cache it for offline use
        if (netResponse.status === 200) {
          const cache = await caches.open('html-cache-v1');
          const netClone = netResponse.clone();
          event.waitUntil(cache.put(req, netClone));  // Cache the cloned response
        }
        return netResponse;
      } catch (err) {
        console.error('Error fetching HTML:', err);
        const cache = await caches.open('html-cache-v1');
        const cachedResponse = await cache.match(req);
        return cachedResponse || caches.match('/offline/'); // Fallback to offline page if cache is empty
      }
    })());
    return;
  }

  // Audio runtime caching
  if (req.destination === 'audio') {
    event.respondWith((async () => {
      const cache = await caches.open('audio-cache-v1');
      const match = await cache.match(req);
      if (match) return match;

      try {
        const net = await fetch(req);
        if (net.status === 200 && req.method === 'GET') {  // Only cache GET requests
          const netClone = net.clone();
          event.waitUntil(cache.put(req, netClone));  // Cache the cloned response
        }
        return net;  // Return the original response
      } catch (err) {
        console.error('Error fetching audio:', err);
        return caches.match('/offline/'); // Fallback if fetch fails
      }
    })());
    return;
  }

  // Cache VTT and JSON files
  if (req.url.endsWith('.png') ||req.url.endsWith('.vtt') || req.url.endsWith('.vtt/') || req.url.endsWith('.json/') || req.url.endsWith('.json') || req.url.endsWith('.epub/') || req.url.endsWith('.epub')) {
    event.respondWith((async () => {
      const cache = await caches.open('media-cache-v1');
      const match = await cache.match(req);
      if (match) return match;

      try {
        const net = await fetch(req);
        if (net.status === 200 && req.method === 'GET') {
          const netClone = net.clone();
          event.waitUntil(cache.put(req, netClone));  // Cache the cloned response
        }
        return net;  // Return the original response
      } catch (err) {
        console.error('Error fetching VTT/JSON/ePub/PNG:', err);
        return caches.match('/offline/'); // Fallback if fetch fails
      }
    })());
    return;
  }

});