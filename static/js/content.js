/**
 * This script handles the asynchronous upload of files, deletion of books, 
 * modal interactions for book management: 
 * displaying of book metadata, and cover image selection.
 * It includes functionality for drag-and-drop file uploads, and chunked file uploads
 */

import { showToast, closeAnyModal, keyFor } from './utils.js';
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
        let finished = 0;
        const total = Array.from(fileInput.files).length;
        if (Math.round(((nextOffset / file.size) * 100)) < 100) {
            curr_percent = Math.round(((nextOffset / file.size) * 100))
        } else {
            curr_percent = 100;
        }

        finished += 1;
        dropContainerText.innerText =
            `Uploading… ${finished}/${total} files done
        Current File: ${curr_percent}%`;

        // recurse until the whole file is sent
        return isLast ? data
            : uploadFileChunked(file, data.existingPath, nextOffset);
    }

    // ------------- main click handler -------------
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
    // Utility: simple HTML-escaper
    function escapeHtml(str = '') {
        return str.replace(/[&<>"']/g, (m) =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]
        );
    }

    // Build the inner HTML for a book anchor
    function buildBookHTML(book, idx) {
        const hasMultiple = (book.list?.length ?? 0) > 1;
        const audio = book.medium === 'both' || book.medium === 'audiobook';
        const text = book.medium === 'both' || book.medium === 'ebook';
        const synced = book.medium === 'both';
        // Last-read element
        let lastRead;
        if (book.last_read_hours_ago != null) {
            if (book.last_read_hours_ago < 1) lastRead = '<p>last read &lt;1 hr ago</p>';
            else if (book.last_read_hours_ago >= 48) lastRead = `<p>last read ${Math.round(book.last_read_hours_ago / 24)} days ago</p>`;
            else if (book.last_read_hours_ago >= 24) lastRead = '<p>last read 1 day ago</p>';
            else lastRead = `<p>last read ${book.last_read_hours_ago} hrs ago</p>`;
        } else {
            lastRead = '<p>Never opened</p>';
        }
        // Progress %
        const pct = Math.min(Math.round(book.progress_percentage), 100);

        let mediumSvg = ``

        if (synced) {
            mediumSvg =
                `
        <p>
            <svg xmlns="http://www.w3.org/2000/svg"
                class="one-rem-icon"
                fill="currentColor"
                viewBox="0 0 512 512">
            <path d="M 256 455.1111111111111 Q 254.22222222222223 453.3333333333333 218.66666666666666 437.3333333333333 L 218.66666666666666 437.3333333333333 L 218.66666666666666 437.3333333333333 Q 182.22222222222223 422.22222222222223 128 419.55555555555554 Q 108.44444444444444 419.55555555555554 85.33333333333333 423.1111111111111 Q 63.111111111111114 425.77777777777777 42.666666666666664 430.22222222222223 Q 24 434.6666666666667 12.444444444444445 437.3333333333333 Q 0.8888888888888888 440.8888888888889 0 440.8888888888889 Q 0 440.8888888888889 0 440.8888888888889 L 0 396.44444444444446 L 0 396.44444444444446 L 0 92.44444444444444 L 0 92.44444444444444 Q 0.8888888888888888 90.66666666666667 39.111111111111114 74.66666666666667 Q 77.33333333333333 59.55555555555556 142.22222222222223 56.888888888888886 Q 191.11111111111111 58.666666666666664 223.11111111111111 67.55555555555556 Q 255.11111111111111 77.33333333333333 256 78.22222222222223 Q 257.77777777777777 77.33333333333333 291.55555555555554 67.55555555555556 Q 325.3333333333333 58.666666666666664 369.77777777777777 56.888888888888886 Q 434.6666666666667 59.55555555555556 472.8888888888889 74.66666666666667 Q 511.1111111111111 90.66666666666667 512 92.44444444444444 L 512 396.44444444444446 L 512 396.44444444444446 L 512 440.8888888888889 L 512 440.8888888888889 Q 512 440.8888888888889 499.55555555555554 437.3333333333333 Q 488 434.6666666666667 469.3333333333333 430.22222222222223 Q 448.8888888888889 425.77777777777777 426.6666666666667 423.1111111111111 Q 403.55555555555554 419.55555555555554 384 419.55555555555554 Q 329.77777777777777 422.22222222222223 293.3333333333333 437.3333333333333 Q 257.77777777777777 453.3333333333333 256 455.1111111111111 L 256 455.1111111111111 Z M 469.3333333333333 386.6666666666667 L 469.3333333333333 119.11111111111111 L 469.3333333333333 386.6666666666667 L 469.3333333333333 119.11111111111111 Q 464 117.33333333333333 458.6666666666667 114.66666666666667 Q 425.77777777777777 101.33333333333333 369.77777777777777 99.55555555555556 Q 332.44444444444446 100.44444444444444 302.22222222222223 109.33333333333333 Q 287.1111111111111 112.88888888888889 279.1111111111111 115.55555555555556 Q 279.1111111111111 115.55555555555556 279.1111111111111 115.55555555555556 Q 278.22222222222223 115.55555555555556 277.3333333333333 116.44444444444444 L 277.3333333333333 398.22222222222223 L 277.3333333333333 398.22222222222223 Q 277.3333333333333 398.22222222222223 278.22222222222223 398.22222222222223 Q 278.22222222222223 398.22222222222223 278.22222222222223 398.22222222222223 Q 297.77777777777777 390.22222222222223 325.3333333333333 384 Q 352 377.77777777777777 383.1111111111111 376.8888888888889 Q 404.44444444444446 376.8888888888889 426.6666666666667 379.55555555555554 Q 449.77777777777777 383.1111111111111 469.3333333333333 386.6666666666667 L 469.3333333333333 386.6666666666667 Z M 234.66666666666666 398.22222222222223 L 234.66666666666666 115.55555555555556 L 234.66666666666666 398.22222222222223 L 234.66666666666666 115.55555555555556 Q 233.77777777777777 115.55555555555556 232.88888888888889 115.55555555555556 Q 225.77777777777777 112 212.44444444444446 108.44444444444444 Q 184 100.44444444444444 142.22222222222223 99.55555555555556 Q 86.22222222222223 101.33333333333333 53.333333333333336 114.66666666666667 Q 47.111111111111114 117.33333333333333 42.666666666666664 119.11111111111111 L 42.666666666666664 386.6666666666667 L 42.666666666666664 386.6666666666667 Q 62.22222222222222 383.1111111111111 85.33333333333333 379.55555555555554 Q 107.55555555555556 376.8888888888889 128.88888888888889 376.8888888888889 Q 160 377.77777777777777 186.66666666666666 384 Q 213.33333333333334 390.22222222222223 233.77777777777777 398.22222222222223 Q 233.77777777777777 398.22222222222223 233.77777777777777 398.22222222222223 Q 234.66666666666666 398.22222222222223 234.66666666666666 398.22222222222223 L 234.66666666666666 398.22222222222223 Z" />
            </svg>
        </p>
        <p>
            <svg xmlns="http://www.w3.org/2000/svg"
                class="one-rem-icon"
                viewBox="0 0 32 32">
            <path fill="currentColor" d="M16 5C9.937 5 5 9.938 5 16v8c0 1.645 1.355 3 3 3h3v-9H7v-2c0-4.984 4.016-9 9-9s9 4.016 9 9v2h-4v9h3c1.645 0 3-1.355 3-3v-8c0-6.063-4.938-11-11-11zM7 20h2v5H8c-.566 0-1-.434-1-1zm16 0h2v4c0 .566-.434 1-1 1h-1z" />
            </svg>
        </p>
              `
        } else if (audio) {
            mediumSvg =
                `<p>
            <svg xmlns="http://www.w3.org/2000/svg"
                class="one-rem-icon"
                viewBox="0 0 32 32">
            <path fill="currentColor" d="M16 5C9.937 5 5 9.938 5 16v8c0 1.645 1.355 3 3 3h3v-9H7v-2c0-4.984 4.016-9 9-9s9 4.016 9 9v2h-4v9h3c1.645 0 3-1.355 3-3v-8c0-6.063-4.938-11-11-11zM7 20h2v5H8c-.566 0-1-.434-1-1zm16 0h2v4c0 .566-.434 1-1 1h-1z" />
            </svg>
        </p>
        `
        } else {
            mediumSvg =
                `<p>
            <svg xmlns="http://www.w3.org/2000/svg"
                class="one-rem-icon"
                fill="currentColor"
                viewBox="0 0 512 512">
            <path d="M 256 455.1111111111111 Q 254.22222222222223 453.3333333333333 218.66666666666666 437.3333333333333 L 218.66666666666666 437.3333333333333 L 218.66666666666666 437.3333333333333 Q 182.22222222222223 422.22222222222223 128 419.55555555555554 Q 108.44444444444444 419.55555555555554 85.33333333333333 423.1111111111111 Q 63.111111111111114 425.77777777777777 42.666666666666664 430.22222222222223 Q 24 434.6666666666667 12.444444444444445 437.3333333333333 Q 0.8888888888888888 440.8888888888889 0 440.8888888888889 Q 0 440.8888888888889 0 440.8888888888889 L 0 396.44444444444446 L 0 396.44444444444446 L 0 92.44444444444444 L 0 92.44444444444444 Q 0.8888888888888888 90.66666666666667 39.111111111111114 74.66666666666667 Q 77.33333333333333 59.55555555555556 142.22222222222223 56.888888888888886 Q 191.11111111111111 58.666666666666664 223.11111111111111 67.55555555555556 Q 255.11111111111111 77.33333333333333 256 78.22222222222223 Q 257.77777777777777 77.33333333333333 291.55555555555554 67.55555555555556 Q 325.3333333333333 58.666666666666664 369.77777777777777 56.888888888888886 Q 434.6666666666667 59.55555555555556 472.8888888888889 74.66666666666667 Q 511.1111111111111 90.66666666666667 512 92.44444444444444 L 512 396.44444444444446 L 512 396.44444444444446 L 512 440.8888888888889 L 512 440.8888888888889 Q 512 440.8888888888889 499.55555555555554 437.3333333333333 Q 488 434.6666666666667 469.3333333333333 430.22222222222223 Q 448.8888888888889 425.77777777777777 426.6666666666667 423.1111111111111 Q 403.55555555555554 419.55555555555554 384 419.55555555555554 Q 329.77777777777777 422.22222222222223 293.3333333333333 437.3333333333333 Q 257.77777777777777 453.3333333333333 256 455.1111111111111 L 256 455.1111111111111 Z M 469.3333333333333 386.6666666666667 L 469.3333333333333 119.11111111111111 L 469.3333333333333 386.6666666666667 L 469.3333333333333 119.11111111111111 Q 464 117.33333333333333 458.6666666666667 114.66666666666667 Q 425.77777777777777 101.33333333333333 369.77777777777777 99.55555555555556 Q 332.44444444444446 100.44444444444444 302.22222222222223 109.33333333333333 Q 287.1111111111111 112.88888888888889 279.1111111111111 115.55555555555556 Q 279.1111111111111 115.55555555555556 279.1111111111111 115.55555555555556 Q 278.22222222222223 115.55555555555556 277.3333333333333 116.44444444444444 L 277.3333333333333 398.22222222222223 L 277.3333333333333 398.22222222222223 Q 277.3333333333333 398.22222222222223 278.22222222222223 398.22222222222223 Q 278.22222222222223 398.22222222222223 278.22222222222223 398.22222222222223 Q 297.77777777777777 390.22222222222223 325.3333333333333 384 Q 352 377.77777777777777 383.1111111111111 376.8888888888889 Q 404.44444444444446 376.8888888888889 426.6666666666667 379.55555555555554 Q 449.77777777777777 383.1111111111111 469.3333333333333 386.6666666666667 L 469.3333333333333 386.6666666666667 Z M 234.66666666666666 398.22222222222223 L 234.66666666666666 115.55555555555556 L 234.66666666666666 398.22222222222223 L 234.66666666666666 115.55555555555556 Q 233.77777777777777 115.55555555555556 232.88888888888889 115.55555555555556 Q 225.77777777777777 112 212.44444444444446 108.44444444444444 Q 184 100.44444444444444 142.22222222222223 99.55555555555556 Q 86.22222222222223 101.33333333333333 53.333333333333336 114.66666666666667 Q 47.111111111111114 117.33333333333333 42.666666666666664 119.11111111111111 L 42.666666666666664 386.6666666666667 L 42.666666666666664 386.6666666666667 Q 62.22222222222222 383.1111111111111 85.33333333333333 379.55555555555554 Q 107.55555555555556 376.8888888888889 128.88888888888889 376.8888888888889 Q 160 377.77777777777777 186.66666666666666 384 Q 213.33333333333334 390.22222222222223 233.77777777777777 398.22222222222223 Q 233.77777777777777 398.22222222222223 233.77777777777777 398.22222222222223 Q 234.66666666666666 398.22222222222223 234.66666666666666 398.22222222222223 L 234.66666666666666 398.22222222222223 Z" />
            </svg>
        </p>`
        }

        return `
        <a href="/player/${book.bookId}"
            class="rounded-rectangle"
            id="${book.bookId}"
            data-uploaded="${idx}"
            data-has-multiple-editions="${hasMultiple}"
            data-title="${escapeHtml(book.title)}"
            data-author="${escapeHtml(book.author)}"
            data-audio="${audio}"
            data-text="${text}"
            data-synced="${synced}">
        <img width="107" height="160"
                src="${book.cover_url}"
                alt="${escapeHtml(book.title)}" />
        <div class="book-details">
            <div class="truncated-info">
                <h3>
                <span>${escapeHtml(book.truncated_title)}</span>
                </h3>
            </div>
            <div class="truncated-info">
                <h4>
                <span>${escapeHtml(book.author)}</span>
                </h4>
            </div>
            <div class="marquee-title-info">
                <h3 class="marquee-container">
                <span class="marquee-text">${escapeHtml(book.title)}</span>
                </h3>
            </div>
            <div class="marquee-title-info">
                <h4 class="marquee-container">
                <span class="marquee-text">${escapeHtml(book.author)}</span>
                </h4>
            </div>

            ${lastRead}
            <div class="formats-and-percentage">
            ${mediumSvg}
            <p>${pct}%</p>
            </div>
        </div>
        </a>`;
    }
    function buildModalHTML(book) {
        const id = book.bookId;
        const esc = s => escapeHtml(s);
        return `
    <div class="modal" id="modal-${id}">
      <h2>Edit: ${esc(book.title)}</h2>
      <form action=""
            class="metadata-form"
            id="modal-single-title-form-${id}"
            method="put">
        <input type="hidden" name="csrfmiddlewaretoken" value="${window.CSRF_TOKEN}" />
        <div class="edit-row">
          <div class="top-row-left">
            <div class="modal-column">
              <label for="title-${id}">Title:</label>
              <input type="text" id="title-${id}" name="title" placeholder="${esc(book.title)}" />
              <label for="author-${id}">Author:</label>
              <input type="text" id="author-${id}" name="author" placeholder="${esc(book.author)}" />
              <label for="isbn-${id}">ISBN:</label>
              <input type="text" id="isbn-${id}" name="isbn" placeholder="${esc(book.isbn || '')}" />
            </div>
            <div class="modal-column">
              <label for="publisher-${id}">Publisher:</label>
              <input type="text" id="publisher-${id}" name="publisher" placeholder="${esc(book.publisher || '')}" />
              <label for="pub-date-${id}">Publication Date:</label>
              <input type="date" id="pub-date-${id}" name="pub-date" value="${book.publication_date || ''}" />
              <label for="language-${id}">Language:</label>
              <input type="text" id="language-${id}" name="language" placeholder="${esc(book.language || '')}" />
            </div>
          </div>
          <img id="edit-cover-${id}"
               class="edit-cover"
               src="${book.cover_url}"
               alt="Cover of ${esc(book.title)}" />
        </div>

        <div id="cover-images-${id}" class="cover-images clickable">
          <input type="hidden" id="selectedImage-${id}" name="selectedImage-${id}" />
          <input type="file"
                 class="cover-upload-input"
                 id="cover-upload-${id}"
                 name="cover-upload-${id}"
                 accept="image/*" />
          <div class="no-covers-found">No Alternate Covers Found Online</div>
        </div>

        <details class="advanced-toggle">
          <summary>Show Advanced</summary>
          <div class="advanced-content">
            <label>
              <input type="checkbox" name="linked-medium"
                     ${book.medium === 'both' ? 'checked' : ''} />
              Linked Medium
            </label>
            <label hidden>
              <input type="number" name="bookId" value="${id}" />
            </label>
            <label>
              New Book ID:
              <input type="number" name="newBookId" value="${id}" />
            </label>
            <label>
              Text File Name:
              <input type="text" class="modal-filefield"
                     name="text-filefield" value="${esc(book.text_filefield || '')}" disabled />
            </label>
            <label>
              Audio File Name:
              <input type="text" class="modal-filefield"
                     name="audio-filefield" value="${esc(book.audio_filefield || '')}" disabled />
              <div aria-hidden="true" class="ghost-input">someValue</div>
            </label>
          </div>
        </details>

        <div class="buttons">
          
          <button type="button" class="download" id="download-${id}">Download</button>
          <button type="button" class="cancel" id="cancel-${id}">Cancel</button>
          <button type="submit">Save</button>
        </div>
      </form>
      <span class="loading-notice" id="loading-${id}">Updating Metadata...</span>
    </div>

    <div id="download-modal-${id}" class="download-modal modal">
      <h2>Download ${esc(book.title)}:</h2>
      <div>
        <button class="cancel" id="cancel-download-${id}">Cancel</button>
        ${['ebook', 'both'].includes(book.medium)
                ? `<a href="/books/${book.text_filefield}"
                 download="${book.text_filefield}">
                <button>Text (.epub)</button>
              </a>`
                : ''}
        ${['audiobook', 'both'].includes(book.medium)
                ? `<a href="${book.audio_filefield.url || ""}"
                 download="${book.audio_filefield}">
                <button>Audio (.m4b)</button>
              </a>`
                : ''}
        ${book.medium === 'both'
                ? `<a href="/synced/${encodeURIComponent(book.title)}-${id}.lbrr"
                 download="${book.title}-${id}.lbrr">
                <button>Synced (.lbrr)</button>
              </a>`
                : ''}
      </div>
    </div>
  `;

        // ${(document.getElementsByName('superuser')[0].content === "True")
        //         ? `<h3 class="permissions-title">Content Visible to Roles:</h3>
        //       <div class="permissions-boxes">
        //         ${window.GROUPS.map(g =>
        //             `<label class="container permissions">
        //              ${esc(g.name)}
        //              <input type="checkbox"
        //                     name="${esc(g.name)}-toggle"
        //                     ${g.banned_books.includes(book.id) ? '' : 'checked'} />
        //              <span class="checkmark"></span>
        //            </label>`
        //         ).join('')}
        //       </div>`
        //         : ''}

        // ${(window.USER_PERMS.is_superuser || window.USER_PERMS.can_delete_books)
        //         ? `<button type="button" class="delete" id="delete-${id}">Delete</button>`
        //         : ''}
    }

    // The main fetch-and-render routine
    async function fetchNewBooks() {
        try {
            const res = await fetch('/api/library');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const books = await res.json();
            books.forEach((book, i) => {
                // only add if id not in DOM
                if (!document.getElementById(book.bookId)) {
                    // console.log("FOUND NEW BOOK!!");
                    // console.log("BUILD MODAL — book was:", book);
                    container.insertAdjacentHTML('beforeend', buildBookHTML(book, i));
                    container.insertAdjacentHTML('beforeend', buildModalHTML(book));
                }
            });
        } catch (err) {
            console.error('Failed to load new books:', err);
        }
        contentModalOverride();
    }

    // initial load
    fetchNewBooks();

    //poll every: X_000 seconds
    setInterval(fetchNewBooks, 60_000);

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
        // clear previous selections when turning mode off
        if (!selectionMode) {
            selectedIds.clear();
            tiles.forEach(t => {
                t.classList.remove('selected');
                t.querySelector('.select-checkbox').checked = false;
            });
        }
    }

    if (toggleBtn && toggleBtn != null) {
        // toggle selection mode on/off
        toggleBtn.addEventListener('click', () => {
            handleSelectionToggle();
        });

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
        let lastTileEl = null;
        // make sure we can do indexOf():
        const tilesArray = Array.from(tiles);

        tilesArray.forEach(tile => {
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
    const overlay = document.getElementById('overlay');
    const cancelButtons = document.querySelectorAll('.cancel');
    const deleteButtons = document.querySelectorAll('.delete')
    const coverImgs = document.querySelectorAll('.edit-cover');
    const coverUploadInputs = document.querySelectorAll('.cover-upload-input');

    deleteButtons.forEach(button => {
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
            });
            let cancel = document.getElementById('cancel-delete');
            cancel.addEventListener("click", function (e) {
                closeAnyModal();
            });
        });
    });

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
                    deleteBook(bookId, "multi");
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
        button.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[1];
            // console.log("Download button clicked for book ID:", bookId);
            let modal = document.getElementById('modal-' + this.id.split('-')[1]);
            modal.style.display = 'none';
            document.getElementById("download-modal-" + bookId).style.display = 'block';
        });
    });

    const editDescButtons = document.querySelectorAll('.desc-edit');
    editDescButtons.forEach(button => {
        button.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[2];
            console.log("Description Edit button clicked for book ID:", bookId);
            const editWindow = document.getElementById(`edit-description-${bookId}`);
            editWindow.contentEditable = true;
            editWindow.style.backgroundColor = "var(--secondary-color)";
            editWindow.style.borderColor = "var(--text-or-stroke-color)";
            editWindow.style.borderWidth = "2px";
            editWindow.style.borderBlockStyle = "dashed";
        });
    });

    const doneEditingDescButtons = document.querySelectorAll('.desc-done');
    doneEditingDescButtons.forEach(button => {
        button.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[2];
            console.log("Description Done button clicked for book ID:", bookId);
            const editWindow = document.getElementById(`edit-description-${bookId}`);
            editWindow.contentEditable = false;
            editWindow.style.backgroundColor = "var(--primary-color)";
            editWindow.style.borderColor = "none"

        });
    });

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
        button.addEventListener('click', async function (e) {
            let allCached = true;
            const btn = this;
            const bookId = btn.id.split('-')[1];
            // console.log("Cache button clicked for book ID:", bookId, " - len: ", parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length));
            if (parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length) > 0) {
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
    });

    const removeCacheButtons = document.querySelectorAll('.removecache');
    removeCacheButtons.forEach(button => {
        button.addEventListener('click', async function (e) {
            const bookId = this.id.split('-')[1];
            if (parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length) > 0) {
                const audioUrl = keyFor("books/" + document.getElementById(`audio-filefield-${bookId}`).value);
                await removeCached(audioUrl);
                console.log("Finished Removing audio Cache");
            }
            let ebookUrl = keyFor("books/" + document.getElementById(`text-filefield-${bookId}`).value);
            if (parseInt(document.getElementById(`text-filefield-${bookId}`).value.length) > 0) {
                // console.log("Text: ", ebookUrl);
                try {
                    const cache = await caches.open('ebook-cache-v1');
                    cache.delete(ebookUrl);
                } catch (err) {
                    console.error('Cache Removal failed:', err);
                }
            }
            markUncached(button);
        });
    });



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
            const audioUrl = keyFor("books/" + document.getElementById(`audio-filefield-${bookId}`).value);
            const key = audioUrl;
            if (parseInt(document.getElementById(`audio-filefield-${bookId}`).value.length) > 0) {
                try {
                    // console.log("trying audio...");
                    const meta = await getMeta(db, key);
                    const total = Number.isFinite(meta?.bytesTotal) ? meta.bytesTotal : meta?.bytesDownloaded;
                    if (meta && Number.isFinite(total) && meta.bytesDownloaded >= total) {
                        markCached(btn);
                    }
                } catch (e) {
                    console.log("issue determining cache badge... ", e);
                    markUncached(btn);
                }
            }
            let ebookUrl = keyFor("books/" + document.getElementById(`text-filefield-${bookId}`).value);
            if (parseInt(document.getElementById(`text-filefield-${bookId}`).value.length) > 0) {
                try {
                    // console.log("trying text:", document.getElementById(`text-filefield-${bookId}`).value);
                    const cache = await caches.open('ebook-cache-v1');
                    const match = await cache.match(ebookUrl);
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
    hydrateCachedBadges();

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

    let audioDownload = document.getElementById("audio-download-multi");
    audioDownload.addEventListener("click", function (e) {
        e.preventDefault();
        multiDownload(selectedIds, "audio");
    });

    let textDownload = document.getElementById("text-download-multi");
    textDownload.addEventListener("click", function (e) {
        e.preventDefault();
        multiDownload(selectedIds, "text");
    });

    let syncedDownload = document.getElementById("synced-download-multi");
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

    cancelButtons.forEach(cbutton => {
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
    });

    coverImgs.forEach(coverImg => {
        coverImg.addEventListener('click', function (e) {
            let bookId = this.id.split('-')[2];
            showCoverOptions(bookId);
        });
    });

    coverUploadInputs.forEach(input => {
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
                // window.location.reload();
            }).catch(err => console.error(err));
        });
    });

    function contentModalOverride() {
        document.querySelectorAll('.rounded-rectangle').forEach(link => {
            link.addEventListener('click', function (e) {
                e.preventDefault();
                if (selectionMode) return;
                // Get the book ID from the link ID
                const bookId = this.id;
                //console.log("Book clicked:", bookId);

                openModal(bookId);
            });
        });
    }

    contentModalOverride();

    overlay.addEventListener('click', function (e) {
        closeAnyModal();
    });

    function openModal(bookId) {
        let modal = document.getElementById('modal-' + bookId);
        overlay.style.display = 'block';
        modal.style.display = 'flex';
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

    function closeModal(modal) {
        overlay.style.display = 'none';
        modal.style.display = 'none';
    }

    function deleteBook(bookId, quantity = "single") {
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
                if (response.ok) {
                    console.log("Book deleted successfully");
                    if (quantity === "single") {
                        window.location.reload();
                    }
                    closeAnyModal();
                    const el = document.getElementById(bookId);
                    if (el) {
                        el.remove();
                    }
                } else {
                    console.error("Error deleting the book:", response.statusText);
                }
            })
            .catch(error => {
                console.error("Error with the request:", error);
            });
        closeAnyModal();
    }

    // Find the form by its ID
    const metadataForms = document.querySelectorAll(".metadata-form");

    // Check if the form exists
    if (metadataForms) {
        metadataForms.forEach(form => {
            //console.log("Form? ", form);
            // Attach a submit event listener to the form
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
        });
    } else {
        console.error("Metadata Form not found.");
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
