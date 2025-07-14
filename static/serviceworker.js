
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

  // Cache media files
  // if (req.url.endsWith('.png') || req.url.endsWith('.webp') || req.url.endsWith('.vtt') || req.url.endsWith('.vtt/') || req.url.endsWith('.json/') || req.url.endsWith('.json') || req.url.endsWith('.epub/') || req.url.endsWith('.epub')) {
  if (req.destination === 'image') {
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
        console.error('Error fetching image:', err);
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

// ---------- helpers: open the same DB as the window scope ----------
const DB_NAME = 'libarr_audio_cache';
const DB_VERSION = 2;
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      console.log("Creating or opening DB!");
      const db = e.target.result;
      // Meta: url -> { bytesTotal, bytesDownloaded, mime, updated }
      // create 'files' store if this is a first-time install
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files', { keyPath: 'url' });
      }
      // create 'chunks' store (new in v2)
      if (!db.objectStoreNames.contains('chunks')) {
        const chunks = db.createObjectStore('chunks', { keyPath: ['url', 'offset'] });
        chunks.createIndex('by_offset', 'offset');
      }
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

// // ---------- central fetch handler ----------
self.addEventListener('fetch', event => {
  const { request } = event;
  // Only intercept .m4b (and future audio) assets
  if (!request.url.endsWith('.m4b')) return;
  // Browsers sometimes send range requests as HEAD first → ignore
  if (request.method !== 'GET') return;
  if (!request.headers.has('Range')) return;
  console.log(request.headers.get('Range'));
  if (request.headers.get('Range') === 'bytes=0-') {
    console.log("First???");
    return;
  }
  console.log("hiiii");
  return;
  // event.respondWith(streamFromIDBOrNetwork(request));
});


/* -----------------------------------------------------------
 *  streamFromIDBOrNetwork()
 *  ---------------------------------------------------------
 *  • Caches each (url, offset) chunk in an IDB object-store.
 *  • Streams cached chunks first, then any missing tail bytes.
 *  • Guarantees Content-Length == bytes_enqueued.
 * --------------------------------------------------------- */
async function streamFromIDBOrNetwork(request) {
  /* ---------- 0. parse Range header -------------------------------- */
  const rangeHeader = request.headers.get('Range') || 'bytes=0-';
  const match = /bytes\s*=\s*(\d+)\s*-\s*(\d*)/i.exec(rangeHeader);
  const from = parseInt(match[1], 10);
  let to = match[2] ? parseInt(match[2], 10) : undefined;

  /* ---------- 1. open database & gather cached chunks -------------- */
  const db = await openDB();
  const store = db.transaction('chunks').objectStore('chunks');

  const cached = [];
  let haveBytes = 0;
  const keyRange = to !== undefined
    ? IDBKeyRange.bound([request.url, from], [request.url, to])
    : IDBKeyRange.lowerBound([request.url, from]);

  await new Promise(done => {
    store.openCursor(keyRange).onsuccess = e => {
      const cur = e.target.result;
      if (!cur) return done();
      cached.push({ data: cur.value.data });
      haveBytes += cur.value.data.byteLength;
      cur.continue();
    };
  });

  /* ---------- 2. build streaming body ------------------------------ */
  const BATCH_BYTES = 4 * 1024 * 1024;   // size of each IDB commit (4 MiB)
  const CHUNK = 1 * 1024 * 1024; 
  let currentOffset = from + haveBytes;   // next byte position to cache

  const body = new ReadableStream({
    async pull(controller) {
      /* ---- local, per-pull state ---- */
      const buffer = [];      // array of Uint8Arrays
      let buffered = 0;       // bytes currently staged for DB

      try {
        /* 1. push any cached chunks first (unchanged) */
        while (cached.length) {
          const chunk = new Uint8Array(cached.shift().data);
          controller.enqueue(chunk);
          haveBytes += chunk.byteLength;
          buffered += chunk.byteLength;   // stage for possible flush
          buffer.push(chunk);
        }

        /* 2. fetch whatever is still missing */
        const needTail =
          to === undefined || haveBytes < (to - from + 1);

        if (needTail) {
          let nextFrom = from + haveBytes;       // moves forward each iteration
          while (to === undefined || nextFrom <= to) {
            const nextTo = to !== undefined
              ? Math.min(nextFrom + CHUNK - 1, to)
              : nextFrom + CHUNK - 1;

            const range = `bytes=${nextFrom}-${nextTo}`;
            const netResp = await fetch(request.url, {
              headers: { Range: range, 'Accept-Encoding': 'identity' }
            });
            if (netResp.status !== 206)
              throw new Error(`Upstream did not honour ${range}`);

            const reader = netResp.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              controller.enqueue(value);
              buffer.push(value);
              buffered += value.byteLength;
              haveBytes += value.byteLength;

              if (buffered >= BATCH_BYTES) {
                await flushBuffer(buffer);
                buffered = 0;
              }
            }
            nextFrom = nextTo + 1;              // advance to next slice
          }
        }

        /* 3. commit any leftover bytes and close */
        await flushBuffer(buffer);
        buffered = 0;
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    }
  });
  /* helper commits staged chunks, then clears the buffer */
  async function flushBuffer(buf) {
    if (!buf.length) return;

    const tx = db.transaction('chunks', 'readwrite');
    const os = tx.objectStore('chunks');
    for (const chunk of buf) {
      os.put({ url: request.url, offset: currentOffset, data: chunk });
      currentOffset += chunk.byteLength;
    }
    await new Promise(ok => tx.oncomplete = ok);
    buf.length = 0;       // reset staging area
  }

  /* ---------- 3. headers ------------------------------------------ */
  const totalBytes = await getTotalBytes(db, request.url) ??
    await fetchContentLength(request.url);

  if (to === undefined) to = totalBytes - 1;

  const contentLen = to - from + 1;

  return new Response(body, {
    status: 206,
    headers: {
      'Content-Type': 'audio/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${from}-${to}/${totalBytes}`,
      'Content-Length': String(contentLen)
    }
  });
}


// --- helpers ---------------------------------------------------------------
function getTotalBytes(db, url) {
  return new Promise(r => {
    db.transaction('files').objectStore('files').get(url).onsuccess =
      e => r(e.target.result?.bytesTotal || null);
  });
}
async function fetchContentLength(url) {
  // const head = await fetch(url, { method: 'HEAD' });
  // return parseInt(head.headers.get('Content-Length'), 10);
  const probe = await fetch(url, { headers: { Range: 'bytes=0-0' } });
  const total = +/\/(\d+)$/.exec(probe.headers.get('Content-Range'))[1];
  return total;
}
