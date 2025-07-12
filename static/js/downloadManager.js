/* downloadManager.js — Kino-style chunked downloader for .m4b audio  */

const DB_NAME = 'libarr_audio_cache';
const DB_VERSION = 2;
const CHUNK_SIZE = 64 * 1024;      // 64 kB — matches HTTP/TCP segment nicely
const FLUSH_LIMIT = 1 * 1024 * 1024; // flush buffer when >1 MB

// ------- 1. open (or create) DB -------------------------------------------
function openAudioDB() {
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

// Helper – put many records in one transaction
async function putChunks(db, url, records) {
    return new Promise((res, rej) => {
        const tx = db.transaction(['chunks', 'files'], 'readwrite');
        const chunkStore = tx.objectStore('chunks');
        const fileStore = tx.objectStore('files');

        for (const { offset, data } of records) {
            chunkStore.put({ url, offset, data });
        }
        // bump bytesDownloaded
        fileStore.get(url).onsuccess = e => {
            const meta = e.target.result || { url };
            meta.bytesDownloaded = (meta.bytesDownloaded || 0) +
                records.reduce((a, r) => a + r.data.length, 0);
            meta.updated = Date.now();
            fileStore.put(meta);
        };

        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
    });
}

// ------- 2. public API: download(url, mime, totalBytes?) --------------------
export async function downloadAudio(url, mime, bytesTotal) {
    const db = await openAudioDB();

    // Resume support ----------------------------------------------------------
    const metaReq = db.transaction('files').objectStore('files').get(url);
    const meta = await new Promise(r => metaReq.onsuccess = () => r(metaReq.result));
    const resumeFrom = meta?.bytesDownloaded || 0;

    // Save initial metadata if new
    if (!meta) {
        db.transaction('files', 'readwrite')
            .objectStore('files')
            .put({ url, mime, bytesTotal, bytesDownloaded: 0, updated: Date.now() });
    }

    // Actual fetch ------------------------------------------------------------
    const headers = resumeFrom ? { 'Range': `bytes=${resumeFrom}-` } : {};
    const response = await fetch(url, { headers });
    if (!response.ok && response.status !== 206 && resumeFrom === 0)
        throw new Error(`Download failed: ${response.status}`);

    // Use length from response if caller didn’t supply one
    if (!bytesTotal) {
        const cr = response.headers.get('Content-Range');    // bytes X-Y/Z
        bytesTotal = cr ? parseInt(cr.split('/')[1], 10) :
            parseInt(response.headers.get('Content-Length'), 10);
        db.transaction('files', 'readwrite')
            .objectStore('files')
            .put({ url, mime, bytesTotal, bytesDownloaded: resumeFrom, updated: Date.now() });
    }

    const reader = response.body.getReader();
    let offset = resumeFrom;
    const buffer = [];
    let bufferedBytes = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer.push({ offset, data: value });
        offset += value.length;
        bufferedBytes += value.length;

        // Flush when buffer > 1 MB
        if (bufferedBytes >= FLUSH_LIMIT) {
            await putChunks(db, url, buffer.splice(0));
            bufferedBytes = 0;
            postProgress(url, offset, bytesTotal);   // ← optional UI hook
        }
    }
    if (buffer.length) await putChunks(db, url, buffer);
    postProgress(url, bytesTotal, bytesTotal);   // 100 %
}

// Custom event so UI can show progress
function postProgress(url, done, total) {
    self.dispatchEvent(new CustomEvent('audio-download-progress', {
        detail: { url, done, total }
    }));
}
