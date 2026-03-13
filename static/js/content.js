/**
 * This script handles the asynchronous upload of files, deletion of books, 
 * modal interactions for book management: 
 * displaying of book metadata, and cover image selection.
 * It includes functionality for drag-and-drop file uploads, and chunked file uploads
 */

import { showToast, closeAnyModal, keyFor, sort, updateBookQuant } from './utils.js';
import { downloadAudio, openAudioDB, getMeta, clearFile } from './downloadManager.js';
// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function () {
    var currentlySelectedToDeleteCount = 0;
    // --- BOOK UPLOADING-- ///
    const dropContainer = document.getElementById("dropcontainer");
    const dropContainerText = document.getElementById("drop-title");
    const csrfToken = document.querySelector('[name=csrfmiddlewaretoken]').value;
    const fileUploadForm = document.getElementById("async-form");
    const uploadBtn = document.getElementById("content_upload");
    const fileInput = document.getElementById("books");

    const CHUNK_SIZE = 20 * 1024 * 1024;   // 20 MB
    let finished = 0;

    // --------------- helpers ---------------
    async function uploadFileChunked(file, existingPath = null, offset = 0) {

        /* ---------- EARLY-EXIT GUARD FOR EMPTY CHUNK ---------- */
        // if offset has caught up to file.size, nothing to send.
        if (offset >= file.size) return;

        const nextOffset = offset + CHUNK_SIZE;
        const chunk = file.slice(offset, nextOffset);

        /* ---------- SKIP 0-BYTE CHUNKS (can happen on some FS?) ---------- */
        // Browsers may create an empty Blob at EOF; avoid extra request.
        if (chunk.size === 0) return;

        const isLast = nextOffset >= file.size;
        const formData = new FormData();

        formData.append("file", chunk, file.name);
        formData.append("filename", file.name);
        formData.append("end", isLast ? "1" : "0");
        formData.append("existingPath", existingPath ?? "null");
        formData.append("nextSlice", nextOffset);

        const res = await fetch("/upload/", {
            method: "POST",
            headers: { "X-CSRFToken": csrfToken },
            body: formData,
            credentials: "include",
        });

        if (!res.ok) {
            dropContainerText.innerText =
                "Something went wrong! Please reload, and try again.";
            // throw new Error(`Status ${res.status}`);
            console.log(`Status ${res.status}`);
        }
        const data = await res.json();

        let curr_percent = 0;
        const total = Array.from(fileInput.files).length;
        if (Math.round(((nextOffset / file.size) * 100)) < 100) {
            curr_percent = Math.round(((nextOffset / file.size) * 100))
        } else {
            curr_percent = 100;
        }

        dropContainerText.innerText =
            `Uploading… ${finished}/${total} files done
        Current File: ${curr_percent}%`;

        // recurse until the whole file is sent
        if (isLast) {
            // Return the final data/response.
            finished += 1;
            return data; 
        } else {
            // Upload the next piece.
            return uploadFileChunked(file, data.existingPath, nextOffset); 
        }
    }

    // ------------- Main Upload click handler -------------
    if (fileUploadForm && uploadBtn && fileInput) {
        uploadBtn.addEventListener("click", async (e) => {
            e.preventDefault();

            /* ---------- FILTER OUT ZERO-BYTE FILES EARLY ---------- */
            // strips stray .DS_Store, thumbs.db, etc.
            const selectedFiles = Array.from(fileInput.files)
                .filter(f => f.size > 0);

            if (selectedFiles.length === 0) {
                alert("Please choose at least one non-empty file.");
                return;
            }

            uploadBtn.disabled = true;  // lock the UI

            try {
                await Promise.all(
                    selectedFiles.map((file) =>
                            uploadFileChunked(file).then(() => {
                        })
                    )
                );

                dropContainerText.innerText = "All files uploaded!";
                finished = 0;
            } catch (err) {
                console.error(err);
                dropContainerText.innerText =
                    "❌ Some uploads failed. Please try again.";
            } finally {
                // make the input reusable
                fileUploadForm.reset();     // clears <input type="file">
                uploadBtn.disabled = false; // unlock UI
            }
        });
    }
    // --- END BOOK UPLOADING-- ///

    const container = document.getElementById('library-grid');
    const modalContainer = document.getElementById('editwindow');
//     // Utility: simple HTML-escaper
//     function escapeHtml(str = '') {
//         return str.replace(/[&<>"']/g, (m) =>
//             ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]
//         );
//     }

    async function fetchNewBooks() {
        try {
            const res = await fetch('/api/library');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const books = await res.json();

            // Maps books to an array of Promises (fetches)
            const fetchPromises = books.map(async (book) => {
                // Check if book is already in DOM
                if (document.getElementById(book.bookId)) return null;

                console.log("FOUND NEW BOOK — ID:", book.bookId);

                try {
                    // Fetch card and modal simultaneously
                    const [cardRes, modalRes] = await Promise.all([
                        fetch('/librarycard/' + book.bookId),
                        fetch('/bookmodal/' + book.bookId)
                    ]);

                    // Check if both succeeded
                    if (cardRes.ok && modalRes.ok) {
                        const cardHtml = await cardRes.text();
                        const modalHtml = await modalRes.text();
                        
                        // Return an object containing both results
                        return [cardHtml, modalHtml, book.bookId];
                    }
                } catch (e) {
                    console.error(`Error fetching data for ${book.bookId}`, e);
                }
                return null;
            });

            const results = await Promise.all(fetchPromises);

            // Filter out nulls and inject valid HTML
            for (const htmlPair of results) {
                if (htmlPair && htmlPair[0] && htmlPair[1]) {
                    // Turn the HTML string into DOM nodes (Fragment)
                    const fragmentCard = document.createRange().createContextualFragment(htmlPair[0]);
                    const cover = fragmentCard.querySelector('img');
                    if (cover) {
                        if (cover.dataset.src != "None") {
                            cover.src = cover.dataset.src;
                            cover.removeAttribute('data-src');  
                        }
                    }
                    console.log("appending new card...")
                    // Append the fragment to the container
                    container.appendChild(fragmentCard);
                    // After appending the new card, override it's click handler to open the modal/select checkbox.
                    contentModalOverride(document.getElementById(htmlPair[2]));
                    setupTileSelection(document.getElementById(htmlPair[2]));

                    const fragmentModal = document.createRange().createContextualFragment(htmlPair[1]);
                    const modal_cover = fragmentModal.querySelector('img');
                    setupCoverOptions(modal_cover);
                    const coverUploadInput = fragmentModal.querySelector('.cover-upload-input');
                    setupCoverUploadInputs(coverUploadInput);
                    const newMetadataForm = fragmentModal.querySelector('form');
                    metadataFormOverride(newMetadataForm);
                    const modalCancelButtons = fragmentModal.querySelectorAll('.cancel');
                    for (const button of modalCancelButtons) {
                        setupCancelButton(button);   
                    }
                    const cacheButton = fragmentModal.querySelector('.cache');
                    if (cacheButton) {
                        setupCacheButton(cacheButton);   
                    }
                    const removeCacheButton = document.querySelector('.removecache');
                    if (removeCacheButton && window.caches) {
                        setupRemoveCacheButton(removeCacheButton);   
                    }
                    const downloadButton = fragmentModal.querySelector('.download');
                    setupDownloadButton(downloadButton);
                    const deleteButton = fragmentModal.querySelector('.delete');
                    setupDeleteButton(deleteButton);
                    const editDescButton = fragmentModal.querySelector('.desc-edit');
                    setupEditButton(editDescButton);
                    const doneEditingDescButton = fragmentModal.querySelector('.desc-done');
                    setupDoneEditingButton(doneEditingDescButton);

                    modalContainer.appendChild(fragmentModal);
                    updateBookQuant();
                }
            }
            const sortBy = document.getElementById('sort-select').value;
            if (sortBy === null) {
                sortBy = 'title';
            }
            const reversed = document.getElementById("sort-direction").dataset.reversed === 'true';
            // console.log("Sorting Reversed: ", reversed);
            sort(reversed, sortBy);
        } catch (err) {
            console.error('Failed to load new books:', err);
        }
    }

    // initial load
    fetchNewBooks();

    //poll every: X_000 seconds
    setInterval(fetchNewBooks, 10_000);

    // --- BOOK MULTI-SELECTION--- ///
    const grid = document.getElementById('library-grid');
    const toggleBtn = document.getElementById('select-mode-btn');
    const tiles = grid.querySelectorAll('.rounded-rectangle');
    const multiEditBtn = document.getElementById("multi-edit-modal-btn");
    const selectAll = document.getElementById("select-all-btn");
    let selectionMode = false;
    var selectedIds = new Set();

    function handleSelectionToggle() {
        selectionMode = !selectionMode;
        grid.classList.toggle('selection-mode', selectionMode);
        toggleBtn.classList.toggle('active', selectionMode);
        toggleBtn.classList.toggle('cancel');
        selectAll.classList.toggle('active', selectionMode);
        selectAll.innerText = "Select All";
        multiEditBtn.classList.toggle('active');
        // clear previous selections when turning mode off or on
        clearSelection();
    }

    function clearSelection(){
        selectedIds.clear();
        tiles.forEach(t => {
            t.classList.remove('selected');
            t.querySelector('.select-checkbox').checked = false;
        });
    }

    if (toggleBtn && toggleBtn != null) {
        // toggle selection mode on/off
        toggleBtn.addEventListener('click', () => {
            handleSelectionToggle();
        });
    }

    multiEditBtn.addEventListener('click', () => {
        if (Array.from(selectedIds).length === 1) {
            openModal(Array.from(selectedIds)[0]);
        } else
            if (Array.from(selectedIds).length > 0) {
                if (Array.from(selectedIds).length === 2) {
                    if (document.getElementById("merge-btn")) {
                        document.getElementById("merge-btn").remove();
                    }
                    const mergeBtn = document.createElement('button');
                    mergeBtn.type = 'button';
                    mergeBtn.id = 'merge-btn';
                    mergeBtn.textContent = 'Attempt to Merge';
                    mergeBtn.classList.add('merge-btn');
                    mergeBtn.addEventListener('click', () => {
                        // Build the query string safely
                        const qs = new URLSearchParams({
                            bookA_ID: Array.from(selectedIds)[0],
                            bookB_ID: Array.from(selectedIds)[1]
                        }).toString();
                        console.log('Merge Button was clicked!');
                        showToast("Titles will attempt alignment, and if possible, merge");
                        closeAnyModal();
                        handleSelectionToggle();
                        fetch(`/merge/?${qs}`, {
                            method: 'POST',
                            headers: {
                                'X-CSRFToken': csrfToken,
                            }
                        }).then(res => {
                            if (!res.ok) throw new Error(`HTTP ${res.status}`);

                            if (res.ok) {
                                // window.location.reload();
                                console.log("Merged!");
                            }
                        }).then(data => {
                            console.log('Server response:', data);
                        }).catch(err => {
                            console.error('Fetch error:', err);
                        });
                    });
                    document.querySelector("#modal-multi-form > div.buttons").insertBefore(mergeBtn, document.querySelector("#modal-multi-form > div.buttons").children[2]);
                } else {
                    if (document.getElementById("merge-btn")) {
                        document.getElementById("merge-btn").remove();
                    }
                }
                openModal("multi");
            }
    });

    selectAll.addEventListener('click', () => {
        selectAll.classList.toggle('cancel');
        console.log("Selected: ", Array.from(document.getElementById('library-grid').querySelectorAll('.rounded-rectangle')).filter(el => window.getComputedStyle(el).display !== 'none').length);

        if (Array.from(selectedIds).length === 0) {
            selectAll.innerText = "Select None";
        } else if (Array.from(selectedIds).length === tiles.length) {
            selectAll.innerText = "Select All";
        } else {
            selectAll.innerText = "Select Inverse";
        }
        
        let selectedTiles = Array.from(grid.querySelectorAll('.rounded-rectangle')).filter(el => window.getComputedStyle(el).display !== 'none');

        selectedTiles.forEach(tile => {
            selectTile(tile);
        });
    });
    // make sure we can do indexOf():
    const tilesArray = Array.from(tiles);
    tilesArray.forEach(tile => {
        setupTileSelection(tile);
    });
    function selectTile(tile) {
        if (multiEditBtn.disabled) {
            multiEditBtn.disabled = false;
        }
        const cb = tile.querySelector('.select-checkbox');
        cb.checked = !cb.checked;
        tile.classList.toggle('selected', cb.checked);

        const id = tile.id;
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);

        let selectedTitles = "";
        Array.from(selectedIds).forEach(id => {
            selectedTitles = selectedTitles + document.getElementById(`title-${id}`).getAttribute("placeholder") + `, `;
        });
        selectedTitles = Array.from(selectedIds).length + " Titles Selected: " + selectedTitles;
        if (selectedTitles.length > 500) {
            selectedTitles = selectedTitles.substring(0, 500) + '...';
        }
        document.getElementById("multi-modal-titles-selected").innerText = selectedTitles;

        if (Array.from(selectedIds).length === 0) {
            multiEditBtn.disabled = true;
        }
    }

    let lastTileEl = null;
    function setupTileSelection(tile) {
        tile.addEventListener('click', e => {
            if (!selectionMode) return;
            e.preventDefault();
            if (e.shiftKey && lastTileEl) {
                const start = tilesArray.indexOf(lastTileEl);
                const end = tilesArray.indexOf(tile);
                const [min, max] = [start, end].sort((a, b) => a - b);

                for (let i = min; i <= max; i++) {
                    if (!selectedIds.has(tilesArray[i].id)) {
                        selectTile(tilesArray[i]);
                    }
                }
                console.log(`Shift‐click: selected tiles ${start} → ${end}`);
            } else {
                selectTile(tile);
                console.log('Normal click');
            }

            lastTileEl = tile;    // remember the actual DOM node

            //console.log('currently selected:', Array.from(selectedIds));
            selectAll.innerText = "Select Inverse";
            if (Array.from(selectedIds).length === tilesArray.length) {
                selectAll.innerText = "Select None";
            }
        });
    }

    const mediaSelect = document.getElementById('media-select');
    mediaSelect.addEventListener('change', () => {
        if (!selectionMode) {
            return;
        }
        handleSelectionToggle();
    });

    const favsBtn = document.getElementById('favsBtn');
    favsBtn.addEventListener('click', () => {
        if (!selectionMode) {
            return;
        }
        handleSelectionToggle();
    });
    // --- END BOOK MULTI-SELECTION--- ///

    // --- METADATA MODALS AND BOOK MANAGEMENT ---

    const deleteButtons = document.querySelectorAll('.delete');
    deleteButtons.forEach(button => {
        setupDeleteButton(button);
    });
    function setupDeleteButton(button) {
        button.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[1];
            console.log("Delete button clicked for book ID:", bookId);
            let modal = document.getElementById('modal-' + this.id.split('-')[1]);
            if (modal) {
                modal.style.display = 'none';
            } // Hide Modal if modal with such id exists, otherwise is a bulk edit.
            let confirmModal = document.getElementById("confirm-modal")
            confirmModal.style.display = 'block';
            let confirmed = document.getElementById("delete-confirm");
            confirmed.addEventListener("click", function (e) {
                document.getElementById("confirm-deny").style.display = "none";
                document.getElementById("loading-delete").style.display = "block";
                deleteBook(bookId);
                document.getElementById("confirm-deny").style.display = "block";
                document.getElementById("loading-delete").style.display = "none";
            });
            let cancel = document.getElementById('cancel-delete');
            cancel.addEventListener("click", function (e) {
                closeAnyModal();
            });
        });
    }

    const deleteMultiple = document.getElementById('delete-multi');
    if (deleteMultiple && document.getElementById('delete-multi') != null) {
        deleteMultiple.addEventListener('click', function (e) {
            currentlySelectedToDeleteCount = 0;
            selectedIds.forEach(bookId => {
                console.log("Multi Delete for book ID:", bookId);
                currentlySelectedToDeleteCount = currentlySelectedToDeleteCount + 1;
                //console.log(currentlySelectedToDeleteCount, "!!!!");
                let modal = document.getElementById('modal-multi');
                modal.style.display = 'none';
                let confirmModal = document.getElementById("confirm-modal")
                confirmModal.style.display = 'block';
                let confirmed = document.getElementById("delete-confirm");
                confirmed.addEventListener("click", function (e) {
                    deleteBook(bookId);
                });
                let cancel = document.getElementById('cancel-delete');
                cancel.addEventListener("click", function (e) {
                    closeAnyModal();
                });
            });
        });
    }

    const downloadButtons = document.querySelectorAll('.download');
    downloadButtons.forEach(button => {
        setupDownloadButton(button);
    });
    function setupDownloadButton(button) {
        button.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[1];
            // console.log("Download button clicked for book ID:", bookId);
            let modal = document.getElementById('modal-' + this.id.split('-')[1]);
            modal.style.display = 'none';
            document.getElementById("download-modal-" + bookId).style.display = 'block';
        });
    }

    const editDescButtons = document.querySelectorAll('.desc-edit');
    editDescButtons.forEach(button => {
        setupEditButton(button);
    });
    function setupEditButton(button) {
        button.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[2];
            // console.log("Description Edit button clicked for book ID:", bookId);

            const editWindow = document.getElementById(`edit-description-${bookId}`);
            editWindow.contentEditable = true;
            editWindow.classList.add('editable-description');

            document.getElementById(`desc-done-${bookId}`).style.display = 'inline';

            this.style.display = 'none';
        });
    }

    const doneEditingDescButtons = document.querySelectorAll('.desc-done');
    doneEditingDescButtons.forEach(button => {
        setupDoneEditingButton(button);
    });
    function setupDoneEditingButton(button) {
        button.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[2];
            // console.log("Description Done button clicked for book ID:", bookId);
            const editWindow = document.getElementById(`edit-description-${bookId}`);
            editWindow.contentEditable = false;
            editWindow.classList.remove('editable-description');

            document.getElementById(`desc-edit-${bookId}`).style.display = 'inline';

            this.style.display = 'none';

            document.getElementById(`description-${bookId}`).value = editWindow.textContent;
        });
    }

    async function getRemoteMediaInfo(url, { withCredentials = false } = {}) {
        const fetchInit = withCredentials ? { credentials: 'include' } : {};
        try {
            const h = await probeWithHEAD(url, fetchInit);
            if (h.bytesTotal) return h;
        } catch { }
        try {
            const r = await probeWithRangeGET(url, fetchInit);
            if (r.bytesTotal) return r;
            return r; // may still have mime + acceptsRange even without total
        } catch { }
        return { bytesTotal: undefined, mime: 'audio/mpeg', acceptsRange: false };
    }

    async function removeCached(url) {
        const key = keyFor(url);
        const db = await openAudioDB();
        await clearFile(db, key); // the helper you already have
    }

    function markCached(btn) {
        console.log("Marking btn: ", btn.id, " as Cached.");
        const bookId = btn.id.split('-')[1];
        const removeCacheBtn = document.getElementById(`removecache-${bookId}`);
        btn.dataset.state = 'cached';
        // btn.disabled = true;
        // btn.textContent = 'Cached';
        btn.style.display = "none";
        removeCacheBtn.style.display = "block";
        if (document.getElementById(`badge-offline-${bookId}`) != null) {
            console.log("Early return for duplicate on title: ", btn.id);
            return;
        }
        console.log("Making badge for: ", btn.id);
        const badge = document.createElement('span');
        badge.className = 'badge-offline';
        badge.id = `badge-offline-${bookId}`;
        badge.textContent = 'Offline Ready';
        removeCacheBtn.insertAdjacentElement('afterend', badge);
        console.log(document.getElementById(`badge-offline-${bookId}`));
    }

    function markUncached(btn) {
        // console.log("NOT Cached!");
        btn.dataset.state = 'uncached';
        btn.disabled = false;
        btn.textContent = 'Offline Cache';
        const card = btn.closest('.book-card') || btn.parentElement;
        const b = card && card.querySelector('.badge-offline');
        if (b) b.remove();
    }

    const cacheButtons = document.querySelectorAll('.cache');
    cacheButtons.forEach(button => {
        setupCacheButton(button);
    });
    function setupCacheButton(button) {
        button.addEventListener('click', async function (e) {
            let allCached = true;
            const btn = this;
            const bookId = btn.id.split('-')[1];
            // console.log("Cache button clicked for book ID:", bookId, " - len: ", parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length));
            if (document.getElementById(`audio-filefield-${bookId}`) && parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length) > 0) {
                const audioUrl = keyFor("books/" + document.getElementById(`audio-filefield-${bookId}`).value);
                // console.log("Audio: ", audioUrl);
                btn.disabled = true;

                try {
                    // 1) Probe size & mime
                    const { bytesTotal, mime } = await getRemoteMediaInfo(audioUrl);

                    // 2) check quota before starting
                    let est, available = Infinity;
                    if (navigator.storage && navigator.storage.estimate) {
                        est = await navigator.storage.estimate();
                        available = est.quota - est.usage;
                    }
                    if (Number.isFinite(bytesTotal) && available < bytesTotal) {
                        throw new Error('Not enough storage available to cache this file.');
                    }

                    await downloadAudio(audioUrl, mime, bytesTotal, bookId);

                    let vttUrl = audioUrl.split('.m4b')[0] + '.vtt';
                    try {
                        const vttNet = await fetch(vttUrl);
                        if (vttNet.status === 200) {
                            console.log("Cached VTT");
                        }
                    } catch (err) {
                        console.error('Cache failed:', err);
                        allCached = false;
                    }

                    let mappingUrl = audioUrl.split('.m4b')[0] + '.json';
                    // console.log(mappingUrl);
                    try {
                        const jsonNet = await fetch(mappingUrl);
                        if (jsonNet.status === 200) {
                            console.log("Cached Mapping JSON");
                        }
                    } catch (err) {
                        console.error('Cache failed:', err);
                        allCached = false;
                    }
                    console.log('Cached for offline:', audioUrl);
                } catch (err) {
                    console.error('Cache failed:', err);
                    allCached = false;
                } finally {
                    btn.disabled = false;
                }
            }

            let ebookUrl = keyFor("books/" + document.getElementById(`text-filefield-${bookId}`).value);
            if (parseInt(document.getElementById(`text-filefield-${bookId}`).value.length) > 0) {
                console.log("Text: ", ebookUrl);
                try {
                    const net = await fetch(ebookUrl);
                    if (net.status === 200) {
                        console.log("Cached");
                    }
                } catch (err) {
                    console.error('Cache failed:', err);
                    allCached = false;
                }
            }
            if (allCached) {
                markCached(btn);
            }
        });
    }

    const removeCacheButtons = document.querySelectorAll('.removecache');
    removeCacheButtons.forEach(button => {
    if (window.caches) {
        setupRemoveCacheButton(button);
    }
    });
    function setupRemoveCacheButton(button) {
        console.log("Setup remove cache button...");
        button.addEventListener('click', async function (e) {
            // console.log("Remove cache button Clicked...");
            const bookId = this.id.split('-')[1];
            if (parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length) > 0) {
                const audioUrl = keyFor("books/" + document.getElementById(`audio-filefield-${bookId}`).value);
                await removeCached(audioUrl);
                console.log("Finished Removing audio Cache");
            }
            let ebookUrl = keyFor("books/" + document.getElementById(`text-filefield-${bookId}`).value);
            if (parseInt(document.getElementById(`text-filefield-${bookId}`).value.length) > 0) {
                console.log("Text: ", ebookUrl);
                try {
                    const cache = await caches.open('ebook-cache-v1');
                    cache.delete(ebookUrl);
                } catch (err) {
                    console.error('Cache Removal failed:', err);
                }
            }
            markUncached(button);
        });
    }

    // ---------- UI helpers ----------
    function markCaching(btn, pct) {
        btn.dataset.state = 'caching';
        btn.disabled = true;
        btn.textContent = `Caching… ${pct}%`;
    }

    // ---------- hydrate on page load ----------
    async function hydrateCachedBadges() {
        console.log("restoring badges");
        const db = await openAudioDB();
        for (const btn of cacheButtons) {
            const bookId = btn.id.split('-')[1];
            // const audioUrl = keyFor("books/" + document.getElementById(`audio-filefield-${bookId}`).value);
            // const key = audioUrl;
            if ( document.getElementById(`audio-filefield-${bookId}`) && (parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length) > 0) ) {
                try {
                    // console.log("trying audio...");
                    const meta = await getMeta(db, keyFor("books/" + document.getElementById(`audio-filefield-${bookId}`).value));
                    const total = Number.isFinite(meta?.bytesTotal) ? meta.bytesTotal : meta?.bytesDownloaded;
                    if (meta && Number.isFinite(total) && meta.bytesDownloaded >= total) {
                        markCached(btn);
                    }
                } catch (e) {
                    console.log("issue determining cache badge... ", e);
                    markUncached(btn);
                }
            }
            // let ebookUrl = keyFor("books/" + document.getElementById(`text-filefield-${bookId}`).value);
            if ( document.getElementById(`text-filefield-${bookId}`) && (parseInt(document.getElementById(`text-filefield-${bookId}`).value.length) > 0) ) {
                try {
                    // console.log("trying text:", document.getElementById(`text-filefield-${bookId}`).value);
                    const cache = await caches.open('ebook-cache-v1');
                    const match = await cache.match(keyFor("books/" + document.getElementById(`text-filefield-${bookId}`).value));
                    // console.log(match);
                    if (match) {
                        markCached(btn);
                    }
                } catch (error) {
                    console.log("issue determining cache badge... ", error);
                }
            }
        }
    }

    if (window.caches) {
        hydrateCachedBadges();
    }

    // ---------- react to live download progress ----------
    window.addEventListener('audio-download-progress', (e) => {
        const { key, url, done, total, bookId } = e.detail;
        const pct = total ? Math.floor((done / total) * 100) : undefined;
        // console.log("Percent: ", pct);

        let btn = document.getElementById("cache-"+bookId);
        if (total && done < total) {
            markCaching(btn, pct);
        } else if (!total) {
            // unknown total → show spinner text
            markCaching(btn, '…');
        } else {
            markCached(btn);
        }
    });

    const downloadMultiple = document.getElementById('download-multi');
    downloadMultiple.addEventListener('click', function (e) {
        e.preventDefault();
        let modal = document.getElementById('modal-multi');
        modal.style.display = 'none';
        document.getElementById("modal-download").style.display = 'block';
    });

    const audioDownload = document.getElementById("audio-download-multi");
    audioDownload.addEventListener("click", function (e) {
        e.preventDefault();
        multiDownload(selectedIds, "audio");
    });

    const textDownload = document.getElementById("text-download-multi");
    textDownload.addEventListener("click", function (e) {
        e.preventDefault();
        multiDownload(selectedIds, "text");
    });

    const syncedDownload = document.getElementById("synced-download-multi");
    syncedDownload.addEventListener('click', function (e) {
        multiDownload(selectedIds, "synced");
    });

    function multiDownload(selectedIds, type) {
        //console.log("MULTI ", type, " DOWNLOAD: ", selectedIds);
        if (selectedIds.length < 1) {
            alert("No Selected Titles!");
            return;
        }
        let filesDownloadedCount = 0;
        selectedIds.forEach(bookId => {
            const downloadLink = document.getElementById(type + "-download-" + bookId);
            //console.log("Downloading: ", downloadLink);
            if (downloadLink) {
                filesDownloadedCount = filesDownloadedCount + 1;
                downloadLink.click();
            }
        });
        if (filesDownloadedCount === 0) {
            alert("No " + type + " copies found among selected titles!");
        }
    }

    const cancelButtons = document.querySelectorAll('.cancel');
    cancelButtons.forEach(cbutton => {
        setupCancelButton(cbutton);
    });
    function setupCancelButton(cbutton) {
        cbutton.addEventListener('click', function (e) {
            let modal = document.getElementById('modal-' + this.id.split('-')[1]);
            if (modal) {
                closeModal(modal);
            }
            let downloadModal = document.getElementById('download-modal-' + this.id.split('-')[2]);
            if (downloadModal) {
                closeModal(downloadModal);
            }
        });
    }

    const coverImgs = document.querySelectorAll('.edit-cover');
    coverImgs.forEach(coverImg => {
        setupCoverOptions(coverImg);
    });
    function setupCoverOptions(coverImg) {
        coverImg.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[2];
            showCoverOptions(bookId);
        });
    }

    const coverUploadInputs = document.querySelectorAll('.cover-upload-input');
    coverUploadInputs.forEach(input => {
        setupCoverUploadInputs(input);
    });
    function setupCoverUploadInputs(input) {
        input.addEventListener('change', function (e) {
            let bookId = this.id.split('-')[2];
            let preview_img = document.getElementById(`edit-cover-${bookId}`);
            preview_img.src = URL.createObjectURL(this.files[0]);

            // As soon as a file is selected, send it via FormData:
            const fd = new FormData();
            fd.append('bookId', bookId);

            // Check This
            fd.append(`cover-upload-${bookId}`, this.files[0]);
            document.getElementById(`modal-single-title-form-${bookId}`).style.display = "none";
            document.getElementById(`loading-${bookId}`).style.display = "block";
            fetch(`/covers/${bookId}/upload`, {
                method: 'POST',
                headers: {
                    'X-CSRFToken': csrfToken,
                },
                body: fd,
            }).then(function (data) {
                console.log("Form data sent");
                window.location.reload();
            }).catch(err => console.error(err));
        });
    }

    function contentModalOverride(link) {
        link.addEventListener('click', function (e) {
            e.preventDefault();
            if (selectionMode) return;
            // Get the book ID from the link ID
            const bookId = this.id;
            // console.log("Book clicked:", bookId);
            openModal(bookId);
        });
    }
    document.querySelectorAll('.rounded-rectangle').forEach(link => {
        contentModalOverride(link);
    });

    const overlay = document.getElementById('overlay');
    overlay.addEventListener('click', function (e) {
        closeAnyModal();
    });

    function openModal(bookId) {
        let modal = document.getElementById('modal-' + bookId);
        overlay.style.display = 'block';
        modal.style.display = 'flex';
    }

    function closeModal(modal) {
        overlay.style.display = 'none';
        modal.style.display = 'none';
    }
    
    function showCoverOptions(bookId) {
        document.documentElement.style.setProperty('--show-hide', 'none');
        let coverImgContainer = document.getElementById(`cover-images-${bookId}`)
        coverImgContainer.style.display = 'flex';

        fetch(`/covers/${bookId}/options`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRFToken': csrfToken
            },
        })
            .then(response => {
                if (!response.ok) {
                    console.log(`Network response was not ok (status ${response.status})`);
                }
                // We expect JSON with an array of image URLs
                return response.json();
            })
            .then(data => {
                // data.images should be an array of image URLs
                //console.log(data);
                const images = data.images;
                if (images.length > 0) {
                    images.forEach(url => {
                        const img = new Image();
                        img.src = url;
                        img.addEventListener('click', function (e) {
                            //console.log(`Clicked on: ${img.src}`)
                            const selectedImageInput = document.getElementById(`selectedImage-${bookId}`);
                            selectedImageInput.value = url;
                            let preview_img = document.getElementById(`edit-cover-${bookId}`);
                            preview_img.src = url;
                        });
                        // Append each image to the container
                        //console.log('Appending img...')
                        coverImgContainer.appendChild(img);
                    });
                } else {
                    console.log("No Covers Found...");
                    document.documentElement.style.setProperty('--show-hide', 'block');
                }
            })
            .catch(error => {
                console.error("Error with the request:", error);
            });
    }

    function deleteBook(bookId) {
        // console.log("In Delete Book");
        // Send the book ID in the body of the DELETE request
        fetch('/content/', {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRFToken': csrfToken
            },
            body: JSON.stringify({ bookId: bookId })
        })
            .then(response => {
                // console.log("Checking fetch responce...");
                if (response.ok) {
                    console.log("Book deleted successfully");
                    closeAnyModal();
                    const cardToDelete = document.getElementById(bookId);
                    if (cardToDelete) {
                        cardToDelete.remove();
                    }
                    console.log("Deleted, recounting...");
                    updateBookQuant();
                } else {
                    console.error("Error deleting the book:", response.statusText);
                }
            })
            .catch(error => {
                console.error("Error with the request:", error);
            });
        closeAnyModal();
        // console.log("All Done");
    }

    // Find the form by its ID
    const metadataForms = document.querySelectorAll(".metadata-form");

    // Check if the form exists
    if (metadataForms) {
        metadataForms.forEach(form => {
            //console.log("Form? ", form);
            // Attach a submit event listener to the form
            metadataFormOverride(form);
        });
    } else {
        console.error("Metadata Form not found.");
    }

    // override metadata form submission
    function metadataFormOverride(form) {
        form.addEventListener("submit", function (event) {
            event.preventDefault(); // Prevent the default form submission
            let bookId = this.id.split('-')[4] ?? "multi";
            form.style.display = "none";
            console.log(bookId);
            document.getElementById(`loading-${bookId}`).style.display = "block";
            let payload = Object.fromEntries(new FormData(form));
            payload["selectedIds"] = Array.from(selectedIds);
            // console.log("Form data to be sent:", payload);
            // Send the form data using the Fetch API
            fetch(form.action, {
                method: "PUT",
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRFToken': csrfToken
                },
                body: JSON.stringify(payload),
                credentials: 'include',
            })
                .then(function (data) {
                    console.log("Form data sent");
                    window.location.reload();
                })
                .catch(function (error) {
                    form.before = "<output>Upload Failed! Please rety.</output>";
                    console.error("An error occurred:", error);
                });
        });
    }

    // Sourced this from here:  nikitahl.com/custom-styled-input-type-file
    if (dropContainer) {
        const dropContainerChildren = dropContainer.querySelectorAll('*');
        const fileInput = document.getElementById("books");
        dropContainer.addEventListener("dragover", (e) => {
            // prevent default to allow drop
            e.preventDefault();
        }, false)

        dropContainer.addEventListener("dragenter", () => {
            dropContainer.classList.add("drag-active");
        })

        dropContainer.addEventListener("dragleave", () => {
            dropContainer.classList.remove("drag-active");
        })

        dropContainer.addEventListener("drop", (e) => {
            e.preventDefault();
            dropContainer.classList.remove("drag-active");
            fileInput.files = e.dataTransfer.files;
        })

        dropContainerChildren.forEach(item => {
            item.addEventListener('dragover', (e) => {
                dropContainer.classList.add("drag-active");
                e.stopPropagation()
            })
            item.addEventListener('dragenter', (e) => {
                dropContainer.classList.add("drag-active");
                e.stopPropagation()
            })
            item.addEventListener('dragleave', (e) => {
                dropContainer.classList.add("drag-active");
                e.stopPropagation()
            })
        })
    }

});
