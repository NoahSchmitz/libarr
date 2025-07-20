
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
  const { pathname } = new URL(req.url, self.location);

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
  if (req.destination === 'image' && !req.url.startsWith('data:image/')) {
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

  // Match GET /locations/<bookId>/  (trailing slash optional)
  const getMatch = req.method === 'GET'
    && pathname.match(/^\/locations\/(\d+)\/?$/);

  // Match POST /locations/<bookId>/   — so we can update the cache, too
  const postMatch = req.method === 'POST'
    && pathname.match(/^\/locations\/(\d+)\/?$/);

  if (getMatch) {
    const [, bookId] = getMatch;
    event.respondWith(serveLocations(req, bookId));
  } else if (postMatch) {
    const [, bookId] = postMatch;
    event.respondWith(storePostAndPassThrough(event, bookId));
  }

});

/* ---------- 0. tiny IDB helper ---------- */
const LOC_DB = 'libarr_locations';
const LOC_STORE = 'loc';            // key: bookId, value: json string
const LOC_DB_VER = 1;

function openLocDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LOC_DB, LOC_DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(LOC_STORE)) {
        db.createObjectStore(LOC_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(id) {
  const db = await openLocDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(LOC_STORE, 'readonly')
      .objectStore(LOC_STORE)
      .get(id);
    tx.onsuccess = () => res(tx.result || null);
    tx.onerror = () => rej(tx.error);
  });
}

async function idbPut(id, json) {
  const db = await openLocDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(LOC_STORE, 'readwrite')
      .objectStore(LOC_STORE)
      .put(json, id);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

/* ----------  Locations GET handler: stale‑while‑revalidate ---------- */
async function serveLocations(req, bookId) {
  /* 2a. try local cache first */
  const cached = await idbGet(bookId);
  if (cached) {
    // Kick off background re‑validation; don’t block response
    revalidate(req, bookId);
    return new Response(cached, {
      headers: { 'Content-Type': 'application/json' }
    });
  }

  /* 2b. cache miss → network */
  const netRes = await fetch(req);
  if (netRes.ok && netRes.headers.get('content-type')?.includes('json')) {
    const cloneText = await netRes.clone().text();
    idbPut(bookId, cloneText);               // don’t await → fire‑and‑forget
  }
  return netRes;
}

/* ---------- Locations background re‑validation ---------- */
function revalidate(req, bookId) {
  fetch(req).then(async res => {
    if (res.ok && res.headers.get('content-type')?.includes('json')) {
      const txt = await res.clone().text();
      idbPut(bookId, txt);
    }
  }).catch(() => { /* offline → ignore */ });
}

/* ---------- Locations POST handler (save after client generation) ---------- */
async function storePostAndPassThrough(event, bookId) {
  // Clone the request so we can read the body twice
  const reqClone = event.request.clone();

  // Parse & stash JSON *before* forwarding
  reqClone.text().then(body => idbPut(bookId, body))
    .catch(() => {/* ignore parse errors */ });

  // Continue to backend unchanged
  return fetch(event.request);
}



// ---------- helpers: open the same DB as the window scope ----------
// const DB_NAME = 'libarr_audio_cache';
// const DB_VERSION = 2;
// function openDB() {
//   return new Promise((resolve, reject) => {
//     const req = indexedDB.open(DB_NAME, DB_VERSION);
//     req.onupgradeneeded = e => {
//       console.log("Creating or opening DB!");
//       const db = e.target.result;
//       // Meta: url -> { bytesTotal, bytesDownloaded, mime, updated }
//       // create 'files' store if this is a first-time install
//       if (!db.objectStoreNames.contains('files')) {
//         db.createObjectStore('files', { keyPath: 'url' });
//       }
//       // create 'chunks' store (new in v2)
//       if (!db.objectStoreNames.contains('chunks')) {
//         const chunks = db.createObjectStore('chunks', { keyPath: ['url', 'offset'] });
//         chunks.createIndex('by_offset', 'offset');
//       }
//     };
//     req.onerror = () => reject(req.error);
//     req.onsuccess = () => resolve(req.result);
//   });
// }

// // // ---------- central fetch handler ----------
// self.addEventListener('fetch', event => {
//   const { request } = event;
//   // Only intercept .m4b (and future audio) assets
//   if (!request.url.endsWith('.m4b')) return;
//   // Browsers sometimes send range requests as HEAD first → ignore
//   if (request.method !== 'GET') return;
//   if (!request.headers.has('Range')) return;
//   console.log(request.headers.get('Range'));
//   if (request.headers.get('Range') === 'bytes=0-') {
//     console.log("First???");
//     return;
//   }
//   console.log("hiiii");
//   return;
//   // event.respondWith(streamFromIDBOrNetwork(request));
// });


// /* -----------------------------------------------------------
//  *  streamFromIDBOrNetwork()
//  *  ---------------------------------------------------------
//  *  • Caches each (url, offset) chunk in an IDB object-store.
//  *  • Streams cached chunks first, then any missing tail bytes.
//  *  • Guarantees Content-Length == bytes_enqueued.
//  * --------------------------------------------------------- */
// async function streamFromIDBOrNetwork(request) {
//   /* ---------- 0. parse Range header ------------------------------- */
//   const rangeHeader = request.headers.get('Range') || 'bytes=0-';
//   const m = /bytes\s*=\s*(\d+)\s*-\s*(\d*)/i.exec(rangeHeader);
//   const from = +m[1];
//   let to = m[2] ? +m[2] : undefined;

//   /* ---------- 1. open database & gather cached chunks -------------- */
//   const db = await openDB();
//   const files = db.transaction('files', 'readwrite').objectStore('files');
//   const chunksStore = db.transaction('chunks').objectStore('chunks');

//   const cached = [];
//   let haveBytes = 0;
//   const keyRange = to !== undefined
//     ? IDBKeyRange.bound([request.url, from], [request.url, to])
//     : IDBKeyRange.lowerBound([request.url, from]);

//   await new Promise(ok => {
//     chunksStore.openCursor(keyRange).onsuccess = e => {
//       const cur = e.target.result;
//       if (!cur) return ok();
//       cached.push({ data: cur.value.data });
//       haveBytes += cur.value.data.byteLength;
//       cur.continue();
//     };
//   });

//   /* ---------- 2. build streaming body ----------------------------- */
//   const NETWORK_SLICE = 256 * 1024;     // 256 KiB
//   const IDB_BATCH_BYTES = 8 * 1024 ** 2;  // 8 MiB

//   let nextOffset = from + haveBytes;  // next byte to request from network
//   let flushOffset = from + haveBytes;  // next offset to write into IDB
//   const stash = [];                // staged Uint8Arrays
//   let stashBytes = 0;

//   const body = new ReadableStream({
//     async pull(ctrl) {
//       // ─── 1. serve cached data first ───────────────────────────────
//       while (cached.length && ctrl.desiredSize > 0) {
//         const chunk = new Uint8Array(cached.shift().data);
//         ctrl.enqueue(chunk);
//         stageForFlush(chunk);
//       }

//       // ─── 2. stream remainder from network with back-pressure ─────
//       while (needMore() && ctrl.desiredSize > 128 * 1024) {
//         const end = chooseEnd(nextOffset);
//         const resp = await fetch(request.url, {
//           headers: {
//             Range: `bytes=${nextOffset}-${end}`,
//             'Accept-Encoding': 'identity'
//           }
//         });
//         if (resp.status !== 206)
//           throw new Error(`server didn’t honour requested range`);

//         for await (const chunk of resp.body) {
//           ctrl.enqueue(chunk);
//           stageForFlush(chunk);

//           if (stashBytes >= IDB_BATCH_BYTES)
//             await flushStash();

//           if (ctrl.desiredSize <= 0) break;  // respect back-pressure
//         }
//         nextOffset = end + 1;
//       }

//       // ─── 3. finished? flush final batch and close ─────────────────
//       if (!needMore()) {
//         await flushStash();
//         ctrl.close();
//       }
//     },
//     cancel() { /* reader closed early  → we can abort fetches if wanted */ }
//   });

//   /* ---------- helper fns ------------------------------------------ */
//   function needMore() {
//     return to === undefined ? true : haveBytes < (to - from + 1);
//   }
//   function chooseEnd(start) {
//     return to !== undefined ? Math.min(start + NETWORK_SLICE - 1, to)
//       : start + NETWORK_SLICE - 1;
//   }
//   function stageForFlush(chunk) {
//     stash.push(chunk);
//     stashBytes += chunk.byteLength;
//     haveBytes += chunk.byteLength;
//   }
//   async function flushStash() {
//     if (!stashBytes) return;
//     const tx = db.transaction('chunks', 'readwrite', { durability: 'relaxed' });
//     const os = tx.objectStore('chunks');
//     for (const chunk of stash) {
//       os.put({ url: request.url, offset: flushOffset, data: chunk });
//       flushOffset += chunk.byteLength;
//     }
//     await new Promise((res, rej) => {
//       tx.oncomplete = () => res();
//       tx.onerror = tx.onabort = () =>
//         rej(tx.error || new Error('IDB transaction failed'));
//     });

//     stash.length = stashBytes = 0;    // reset
//   }

//   /* ---------- 3. compute headers ---------------------------------- */
//   let totalBytes = await getTotalBytes(db, request.url);
//   if (totalBytes == null) {
//     totalBytes = await fetchContentLength(request.url);
//     // remember it so we don’t probe next time
//     // files.put({ url: request.url, bytesTotal: totalBytes });
//   }
//   if (to === undefined) to = totalBytes - 1;

//   const contentLen = to - from + 1;

//   return new Response(body, {
//     status: 206,
//     headers: {
//       'Content-Type': 'audio/mp4',
//       'Accept-Ranges': 'bytes',
//       'Content-Range': `bytes ${from}-${to}/${totalBytes}`,
//       'Content-Length': String(contentLen)
//     }
//   });
// }

// // --- helpers ---------------------------------------------------------------
// function getTotalBytes(db, url) {
//   return new Promise(r => {
//     db.transaction('files').objectStore('files').get(url).onsuccess =
//       e => r(e.target.result?.bytesTotal || null);
//   });
// }
// async function fetchContentLength(url) {
//   // const head = await fetch(url, { method: 'HEAD' });
//   // return parseInt(head.headers.get('Content-Length'), 10);
//   const probe = await fetch(url, { headers: { Range: 'bytes=0-0' } });
//   const total = +/\/(\d+)$/.exec(probe.headers.get('Content-Range'))[1];
//   return total;
// }
