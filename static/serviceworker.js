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

/* ================= Audio cache (IndexedDB) ================= */
const AUDIO_DB = 'libarr_audio_cache';
const AUDIO_DB_VER = 3;
const FILES = 'files';
const CHUNKS = 'chunks';

function openAudioDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AUDIO_DB, AUDIO_DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(FILES)) {
        db.createObjectStore(FILES, { keyPath: 'url' });
      }
      if (!db.objectStoreNames.contains(CHUNKS)) {
        const os = db.createObjectStore(CHUNKS, { keyPath: ['url','offset'] });
        os.createIndex('by_url_offset', ['url','offset']);
      } else {
        const os = req.transaction.objectStore(CHUNKS);
        if (!os.indexNames.contains('by_url_offset')) {
          os.createIndex('by_url_offset', ['url','offset']);
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getFileMeta(db, url) {
  return new Promise((res, rej) => {
    const tx = db.transaction(FILES, 'readonly');
    const r = tx.objectStore(FILES).get(url);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
}

// Read all chunk records that intersect [start, end] (inclusive).
function readIntersectingChunks(db, url, start, end) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHUNKS, 'readonly');
    const idx = tx.objectStore(CHUNKS).index('by_url_offset');
    const range = IDBKeyRange.bound([url, 0], [url, end]); // includes any chunk starting <= end

    const out = [];
    idx.openCursor(range).onsuccess = e => {
      const cur = e.target.result;
      if (!cur) return; // done
      const rec = cur.value; // { url, offset, data: Uint8Array }
      const recStart = rec.offset;
      const recEnd = rec.offset + rec.data.length - 1;
      // Keep only those overlapping the requested window
      if (recEnd >= start && recStart <= end) {
        out.push(rec);
      }
      cur.continue();
    };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
  });
}

function parseRangeHeader(h, total) {
  if (!h) return null;
  // If there are commas, it's a multi-range request. We don't implement multipart/byteranges.
  if (h.includes(',')) return { multi: true, total };
  const m = /^bytes=(\d*)-(\d*)$/i.exec(h.trim());
  if (!m) return null;
  let [ , s, e ] = m;
  let start, end;
  if (s === '' && e === '') return null;
  if (s === '') {                    // suffix range: bytes=-N
    const suffix = parseInt(e, 10);
    if (!Number.isFinite(suffix)) return null;
    end = total - 1; start = Math.max(0, total - suffix);
  } else {
    start = parseInt(s, 10);
    end = e ? parseInt(e, 10) : (total - 1); // open-ended range
  }
  if (!(Number.isFinite(start) && Number.isFinite(end))) return null;
  if (start < 0 || end < start) return null;
  if (start >= total) return { unsatisfiable: true, total };
  return { start, end: Math.min(end, total - 1), total };
}

function commonAudioHeaders(meta, len) {
  const h = {
    'Accept-Ranges': 'bytes',
    'Content-Type': meta?.mime || 'audio/mpeg',
  };
  if (Number.isFinite(len)) h['Content-Length'] = String(len);
  return h;
}

// Stream a byte window [start, end] from IDB chunks (no copying entire file).
async function streamRangeFromIDB(db, url, start, end) {
  const chunks = await readIntersectingChunks(db, url, start, end);
  // Sort by offset (defensive)
  chunks.sort((a, b) => a.offset - b.offset);

  // Optional: verify continuous coverage
  let pos = start;
  for (const c of chunks) {
    const cStart = c.offset;
    const cEnd = c.offset + c.data.length - 1;
    if (cEnd < pos) continue;
    if (cStart > pos) {
      // gap -> caller can decide to fall back to network
      return { stream: null, covered: [start, pos - 1] };
    }
    pos = Math.min(cEnd + 1, end + 1);
    if (pos > end) break;
  }
  if (pos <= end) {
    return { stream: null, covered: [start, pos - 1] };
  }

  const stream = new ReadableStream({
    start(controller) {
      for (const c of chunks) {
        const cStart = c.offset;
        const cEnd = c.offset + c.data.length - 1;
        if (cEnd < start || cStart > end) continue;
        const s = Math.max(0, start - cStart);
        const e = Math.min(c.data.length, end - cStart + 1);
        controller.enqueue(c.data.subarray(s, e));
      }
      controller.close();
    }
  });
  return { stream, covered: [start, end] };
}

async function handleAudioRequest(req) {
  const db = await openAudioDB();

  const u = new URL(req.url);
  const keyFull = u.href;          // normalized absolute
  const keyPath = u.pathname;      // legacy path-only

  let meta = await getFileMeta(db, keyFull);
  if (!meta) meta = await getFileMeta(db, keyPath);
  if (!meta) {
    // not cached → try network (or 503 if offline, your choice)
    try { return await fetch(req); }
    catch { return new Response('offline', { status: 503 }); }
  }

  // Use the exact key the record was stored with for chunk lookups:
  const storageKey = meta.url || keyFull;

  const total = Number.isFinite(meta.bytesTotal) ? meta.bytesTotal : meta.bytesDownloaded;
  const fullyCached = Number.isFinite(total) && meta.bytesDownloaded >= total;


  // HEAD support
  if (req.method === 'HEAD') {
    return new Response(null, { status: 200, headers: commonAudioHeaders(meta, meta.bytesTotal) });
  }

  const rh = req.headers.get('Range');
  if (!rh) {
    const { stream } = await streamRangeFromIDB(db, storageKey, start, end);
    if (!stream) {
      // Shouldn't happen for fully cached files; be defensive:
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${meta.bytesTotal}` } });
    }
    return new Response(stream, { status: 200, headers: commonAudioHeaders(meta, meta.bytesTotal) });
  }

  // Range request
  const r = parseRangeHeader(rh, meta.bytesTotal);
  // Multi-range or invalid -> 416 so browser retries with a simpler range
  if (!r || r.multi) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${meta.bytesTotal}` }
    });
  }
  if (r.unsatisfiable) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${meta.bytesTotal}` }
    });
  }

  const { start, end } = r;
  const { stream, covered } = await streamRangeFromIDB(db, storageKey, start, end);
  if (!stream) {
    // A gap would be unexpected if fully cached; respond 416 instead of fetch(req)
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${meta.bytesTotal}` }
    });
  }

  const len = covered[1] - covered[0] + 1; // inclusive end per RFC 7233
  return new Response(stream, {
      status: 206,
      headers: {
        ...commonAudioHeaders(meta, len),
        'Content-Range': `bytes ${covered[0]}-${covered[1]}/${meta.bytesTotal}`
      }
    });
}

// Decide if a request is "audio-like" when destination is missing on some browsers
function isAudioRequest(req) {
  // Some browsers report "audio", others "video"; DevTools may say "media"
  if (req.destination === 'audio' || req.destination === 'video' || req.destination === 'media') return true;
  const accept = req.headers.get('Accept') || '';
  if (accept.includes('audio/') || accept.includes('video/')) return true;
  const p = new URL(req.url).pathname.toLowerCase();
  return /\.(mp3|m4a|m4b|aac|ogg|opus)$/.test(p);
}


self.addEventListener('fetch', event => {
  const req = event.request;
  const { pathname } = new URL(req.url, self.location);

  if (req.method === 'GET' && isAudioRequest(req)) {
    event.respondWith(handleAudioRequest(req));
    return;
  }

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

  // Cache image files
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
  const getMatch = req.method === 'GET' && pathname.match(/^\/locations\/(\d+)\/?$/);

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

  if (req.url.endsWith('.vtt') || req.url.endsWith('.vtt/')|| req.url.endsWith('.epub/') || req.url.endsWith('.epub')) {
    event.respondWith((async () => {
      const cache = await caches.open('ebook-cache-v1');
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