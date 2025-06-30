
var staticCacheName = "django-pwa-v" + new Date().getTime();
var filesToCache = [
  '/offline/',
  'static/js/main.js',
  'static/js/offline-reader.js',
  'static/js/index.js',
  'static/js/content.js',
  'static/js/downloader.js',
  'static/js/epub.min.js',
  'static/js/jobs.js',
  'static/js/libarr-reader.js',
  'static/js/librarygrid.js',
  'static/js/personal.js',
  'static/js/register.js',
  'static/js/users.js',
  '/static/css/django-pwa-app.css',
  'static/ios/512.png', 'static/ios/20.png', 'static/ios/100.png', 'static/ios/29.png', 'static/ios/180.png',
  'static/ios/256.png', 'static/ios/114.png', 'static/ios/50.png', 'static/ios/76.png', 'static/ios/1024.png',
  'static/ios/57.png', 'static/ios/64.png', 'static/ios/152.png', 'static/ios/167.png', 'static/ios/87.png',
  'static/ios/60.png', 'static/ios/32.png', 'static/ios/40.png', 'static/ios/128.png', 'static/ios/144.png',
  'static/ios/192.png', 'static/ios/72.png', 'static/ios/58.png', 'static/ios/16.png', 'static/ios/80.png',
  'static/ios/120.png', 'static/android/android-launchericon-144-144.png', 'static/android/android-launchericon-512-512.png',
  'static/android/android-launchericon-96-96.png', 'static/android/android-launchericon-72-72.png', 'static/android/android-launchericon-192-192.png',
  'static/android/android-launchericon-48-48.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-80.png',
  'static/windows11/Square44x44Logo.scale-125.png', 'static/windows11/LargeTile.scale-100.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-16.png',
  'static/windows11/Square44x44Logo.targetsize-72.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-72.png', 'static/windows11/StoreLogo.scale-100.png',
  'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-64.png', 'static/windows11/SmallTile.scale-150.png', 'static/windows11/Wide310x150Logo.scale-125.png',
  'static/windows11/SplashScreen.scale-125.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-96.png', 'static/windows11/Square44x44Logo.targetsize-16.png',
  'static/windows11/Square44x44Logo.altform-unplated_targetsize-16.png', 'static/windows11/LargeTile.scale-150.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-256.png',
  'static/windows11/LargeTile.scale-200.png', 'static/windows11/Wide310x150Logo.scale-150.png', 'static/windows11/Wide310x150Logo.scale-100.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-72.png',
  'static/windows11/Square44x44Logo.scale-200.png', 'static/windows11/Square44x44Logo.targetsize-30.png', 'static/windows11/Wide310x150Logo.scale-200.png',
  'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-96.png', 'static/windows11/SplashScreen.scale-150.png', 'static/windows11/Square150x150Logo.scale-400.png',
  'static/windows11/StoreLogo.scale-125.png', 'static/windows11/Square44x44Logo.targetsize-44.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-24.png',
  'static/windows11/Square44x44Logo.altform-unplated_targetsize-40.png', 'static/windows11/SmallTile.scale-200.png', 'static/windows11/Square44x44Logo.targetsize-80.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-64.png',
  'static/windows11/Square44x44Logo.scale-150.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-40.png', 'static/windows11/Square44x44Logo.targetsize-64.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-32.png',
  'static/windows11/Square44x44Logo.targetsize-36.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-48.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-36.png', 'static/windows11/Square44x44Logo.targetsize-24.png',
  'static/windows11/LargeTile.scale-125.png', 'static/windows11/Square44x44Logo.targetsize-32.png', 'static/windows11/SplashScreen.scale-200.png', 'static/windows11/SmallTile.scale-125.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-44.png',
  'static/windows11/Wide310x150Logo.scale-400.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-24.png', 'static/windows11/Square44x44Logo.targetsize-48.png', 'static/windows11/StoreLogo.scale-150.png',
  'static/windows11/Square44x44Logo.altform-unplated_targetsize-30.png', 'static/windows11/Square150x150Logo.scale-100.png', 'static/windows11/Square44x44Logo.targetsize-96.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-48.png',
  'static/windows11/SplashScreen.scale-100.png', 'static/windows11/Square44x44Logo.targetsize-256.png', 'static/windows11/SplashScreen.scale-400.png', 'static/windows11/Square150x150Logo.scale-125.png',
  'static/windows11/Square44x44Logo.altform-unplated_targetsize-32.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-80.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-60.png',
  'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-60.png', 'static/windows11/Square150x150Logo.scale-200.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-44.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-20.png',
  'static/windows11/SmallTile.scale-400.png', 'static/windows11/StoreLogo.scale-400.png', 'static/windows11/Square44x44Logo.targetsize-20.png', 'static/windows11/Square44x44Logo.scale-400.png', 'static/windows11/StoreLogo.scale-200.png', 'static/windows11/SmallTile.scale-100.png',
  'static/windows11/LargeTile.scale-400.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-256.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-36.png', 'static/windows11/Square44x44Logo.targetsize-60.png',
  'static/windows11/Square44x44Logo.targetsize-40.png', 'static/windows11/Square44x44Logo.altform-unplated_targetsize-20.png', 'static/windows11/Square150x150Logo.scale-150.png', 'static/windows11/Square44x44Logo.altform-lightunplated_targetsize-30.png', 'static/windows11/Square44x44Logo.scale-100.png'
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
  if (req.url.endsWith('.png') || req.url.endsWith('.webp') || req.url.endsWith('.vtt') || req.url.endsWith('.vtt/') || req.url.endsWith('.json/') || req.url.endsWith('.json') || req.url.endsWith('.epub/') || req.url.endsWith('.epub')) {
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

  // Runtime caching for JS files
  if (req.destination === 'script' || req.url.endsWith('.js')) {
    event.respondWith((async () => {
      const cache = await caches.open('js-cache-v1');
      const cachedResponse = await cache.match(req);
      if (cachedResponse) return cachedResponse;

      try {
        const networkResponse = await fetch(req);
        // only cache successful GET responses
        if (networkResponse.status === 200 && req.method === 'GET') {
          event.waitUntil(cache.put(req, networkResponse.clone()));
        }
        return networkResponse;
      } catch (err) {
        console.error('Fetch failed for JS:', err);
        // option: serve a fallback stub if you have one
        return cache.match('/offline/') || Response.error();
      }
    })());
    return;
  }

});