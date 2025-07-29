import { keyFor } from './utils.js';

const DB_NAME = 'libarr_audio_cache';
const DB_VERSION = 3;
const CHUNK_SIZE = 64 * 1024;       // not used yet, but kept for clarity
const FLUSH_LIMIT = 1 * 1024 * 1024;

// ------- DB open / schema ---------------------------------------------------
export function openAudioDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = e => {
      const db = e.target.result;

      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files', { keyPath: 'url' });
      }
      if (!db.objectStoreNames.contains('chunks')) {
        const chunks = db.createObjectStore('chunks', { keyPath: ['url', 'offset'] });
        // CHANGED: index by (url, offset) so we can iterate ranges for one URL efficiently
        chunks.createIndex('by_url_offset', ['url', 'offset'], { unique: false });
      } else {
        // If upgrading from v2: ensure the index exists
        const chunks = req.transaction.objectStore('chunks');
        if (!chunks.indexNames.contains('by_url_offset')) {
          chunks.createIndex('by_url_offset', ['url', 'offset'], { unique: false });
        }
      }
    };

    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      // Close proactively if another tab upgrades
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// ------- small helpers ------------------------------------------------------
export function getMeta(db, url) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readonly');
    const os = tx.objectStore('files');
    const r = os.get(url);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
}

function putMeta(db, meta) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Delete all chunks + meta for a URL (used if server ignores Range on resume)
export async function clearFile(db, url) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['chunks', 'files'], 'readwrite');
    const chunks = tx.objectStore('chunks');
    const files  = tx.objectStore('files');
    // Delete chunk range [url, 0]..[url, MAX]
    const MAX = Number.MAX_SAFE_INTEGER;
    const idx = chunks.index('by_url_offset');
    const range = IDBKeyRange.bound([url, 0], [url, MAX]);
    const cursorReq = idx.openCursor(range);
    cursorReq.onsuccess = e => {
      const cur = e.target.result;
      if (cur) {
        cur.delete();
        cur.continue();
      }
    };
    files.delete(url);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Batch insert chunks and advance bytesDownloaded to the highest offset written
async function putChunks(db, url, records) {
  if (!records.length) return;
  return new Promise((res, rej) => {
    const tx = db.transaction(['chunks', 'files'], 'readwrite');
    const chunkStore = tx.objectStore('chunks');
    const fileStore  = tx.objectStore('files');

    let maxEnd = 0;
    for (const { offset, data } of records) {
      chunkStore.put({ url, offset, data });             // data: Uint8Array is fine
      const end = offset + data.length;
      if (end > maxEnd) maxEnd = end;
    }

    // Set bytesDownloaded to the max end we just persisted (idempotent & monotonic)
    const g = fileStore.get(url);
    g.onsuccess = () => {
      const meta = g.result || { url };
      meta.bytesDownloaded = Math.max(meta.bytesDownloaded || 0, maxEnd);
      meta.updated = Date.now();
      fileStore.put(meta);
    };

    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

// ------- Parse helpers ------------------------------------------------------
function parseContentRange(cr) {
  // e.g. "bytes 100-199/1000"
  if (!cr) return null;
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(cr);
  if (!m) return null;
  return {
    start: parseInt(m[1], 10),
    end:   parseInt(m[2], 10),
    total: m[3] === '*' ? undefined : parseInt(m[3], 10),
  };
}

// ------- public API: download(url, mime, totalBytes?) -----------------------
export async function downloadAudio(url, mime, bytesTotal) {
  const key = keyFor(url);                 // canonical absolute href used as DB key
  const db  = await openAudioDB();

  // Read meta by canonical key
  let meta = await getMeta(db, key);
  let resumeFrom = meta?.bytesDownloaded || 0;

  // Save initial metadata if new (store url: key)
  if (!meta) {
    meta = {
      url: key,
      mime,
      bytesTotal: bytesTotal ?? null,
      bytesDownloaded: 0,
      updated: Date.now(),
    };
    await putMeta(db, meta);
  }

  // Build headers for resume when possible
  const headers = resumeFrom ? { Range: `bytes=${resumeFrom}-` } : {};
  let response = await fetch(url, { headers });

  // Server ignored Range on resume → clear and redownload from 0 using same key
  if (resumeFrom > 0 && response.status === 200) {
    console.warn('Server ignored Range on resume; redownloading from 0');
    await clearFile(db, key);
    meta = {
      url: key,
      mime,
      bytesTotal: null,
      bytesDownloaded: 0,
      updated: Date.now(),
    };
    await putMeta(db, meta);
    resumeFrom = 0;
    response = await fetch(url); // no range
  }

  if (!response.ok && !(response.status === 206 || response.status === 200)) {
    throw new Error(`Download failed: ${response.status}`);
  }

  // Determine total size & actual start offset based on headers
  let startOffset = resumeFrom;
  const cr = parseContentRange(response.headers.get('Content-Range'));
  if (response.status === 206 && cr) {
    startOffset = cr.start;
    if (!bytesTotal && cr.total !== undefined) bytesTotal = cr.total;
  } else if (!bytesTotal) {
    const len = parseInt(response.headers.get('Content-Length'), 10);
    if (Number.isFinite(len)) {
      bytesTotal = response.status === 200 ? len : (resumeFrom + len);
    }
  }

  // Persist discovered meta immediately (by key)
  if (meta.bytesTotal !== bytesTotal || meta.mime !== mime) {
    meta.bytesTotal = bytesTotal ?? null;
    meta.mime = mime;
    meta.updated = Date.now();
    await putMeta(db, meta);
  }

  // Stream body into IndexedDB in buffered batches
  const reader = response.body.getReader();
  let offset = startOffset;
  const buffer = [];
  let bufferedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer.push({ offset, data: value });  // value is a Uint8Array
    offset += value.length;
    bufferedBytes += value.length;

    if (bufferedBytes >= FLUSH_LIMIT) {
      const toFlush = buffer.splice(0);
      await putChunks(db, key, toFlush);
      bufferedBytes = 0;
      postProgress(key, Math.min(offset, bytesTotal ?? offset), bytesTotal ?? undefined);
    }
  }

  if (buffer.length) {
    await putChunks(db, key, buffer);
  }

  // Finalize meta so SW treats as "fully cached"
  {
    const tx = db.transaction('files', 'readwrite');
    const files = tx.objectStore('files');
    const r = files.get(key);
    r.onsuccess = () => {
      const m = r.result || { url: key };
      if (!Number.isFinite(m.bytesTotal)) m.bytesTotal = offset;       // infer if unknown
      m.bytesDownloaded = Math.max(m.bytesDownloaded || 0, offset);
      m.updated = Date.now();
      m.complete = true;
      files.put(m);
    };
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }

  postProgress(key, bytesTotal ?? offset, bytesTotal ?? offset);
}


// Custom event so UI can show progress
function postProgress(url, done, total) {
  self.dispatchEvent(new CustomEvent('audio-download-progress', {
    detail: { url, done, total }
  }));
}
