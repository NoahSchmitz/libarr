/**
 * This script handles the asynchronous upload of files, deletion of books, 
 * modal interactions for book management: 
 * displaying of book metadata, and cover image selection.
 * It includes functionality for drag-and-drop file uploads, and chunked file uploads
 */

// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function () {
    var currentlySelectedToDeleteCount = 0;
    // --- BOOK UPLOADING-- ///
    // Find the form by its ID
    const form = document.getElementById("async-form");
    const dropContainer = document.getElementById("dropcontainer");
    const csrfToken = document.querySelector('[name=csrfmiddlewaretoken]').value;

    let fileUploadError = "";
    let progressFiles = 0;
    let totalFiles = 0;

    const fileUploadForm = document.getElementById("async-form");
    // Check if the form exists
    if (fileUploadForm) {
        // Attach a submit event listener to the form
        fileUploadForm.addEventListener("submit", function (e) {
            console.log("🐛 submit handler fired");
            e.preventDefault();                      // stop the normal POST
            const books = document.getElementById("books");
            console.log("books input:", books);
            console.log("books.files length:", books.files.length, books.files);
            totalFiles = books.files.length;
            for (const file of books.files) {
                console.log("iterating file:", file);
                upload_file(0, null, file);
                progressFiles++;
            }
        });
    }

    const CHUNK_SIZE = 20 * 1024 * 1024; // 20 MB

    // Uploads files in chunks via fetch
    function upload_file(offset = 0, existingPath = null, file) {
        const nextOffset = offset + CHUNK_SIZE;
        const chunk = file.slice(offset, nextOffset);
        const isLast = nextOffset >= file.size ? 1 : 0;

        const formData = new FormData();
        formData.append('file', chunk);
        formData.append('filename', file.name);
        formData.append('end', isLast);
        formData.append('existingPath', existingPath);
        formData.append('nextSlice', nextOffset);

        fetch('/upload/', {
            method: 'POST',
            headers: {
                'X-CSRFToken': csrfToken
            },
            body: formData,
            credentials: 'include'
        })
            .then(response => {
                if (!response.ok) {
                    throw new Error(`Upload failed with status ${response.status}`);
                }
                return response.json();
            })
            .then(data => {
                let curr_percent = 0;
                if (Math.round(((nextOffset / file.size) * 100)) < 100) {
                    curr_percent = Math.round(((nextOffset / file.size) * 100))
                } else {
                    curr_percent = 100;
                }
                dropContainer.innerText =
                    `Please don't refresh until all books uploaded...
                    Page will refresh shortly...
                    Progress: ${progressFiles}/${totalFiles} files
                    Current File: ${curr_percent}%`;

                if (!isLast) {
                    // more to upload
                    upload_file(nextOffset, data.existingPath, file);
                } else {
                    // final chunk
                    // if (progressFiles === totalFiles) {
                    //     form.reset();                // clear file-input selection
                    //     setTimeout(window.location.reload(), 10000);
                    // }
                    console.log("Done?");
                }
            })
            .catch(err => {
                fileUploadError =
                    "Possible error uploading file. Please refresh and try again.";
                dropContainer.textContent = fileUploadError;
                console.error("Chunk upload error:", err);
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
    const text  = book.medium === 'both' || book.medium === 'ebook';
    const synced = book.medium === 'both';
    // Last-read element
    let lastRead;
    if (book.last_read_hours_ago != null) {
        if (book.last_read_hours_ago < 1)         lastRead = '<p>last read &lt;1 hr ago</p>';
        else if (book.last_read_hours_ago >= 48) lastRead = `<p>last read ${Math.round(book.last_read_hours_ago/24)} days ago</p>`;
        else if (book.last_read_hours_ago >= 24) lastRead = '<p>last read 1 day ago</p>';
        else                                     lastRead = `<p>last read ${book.last_read_hours_ago} hrs ago</p>`;
    } else {
        lastRead = '<p>Never opened</p>';
    }
    // Progress %
    const pct = Math.min(Math.round(book.progress_percentage), 100);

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
                src="/static/placeholder.png"
                data-src="${book.cover_url}"
                alt="${escapeHtml(book.title)}" />
        <div class="book-details">
            <div class="truncated-info">
            <h3><span>${escapeHtml(book.title)}</span></h3>
            </div>
            <div class="truncated-info">
            <h4><span>${escapeHtml(book.author)}</span></h4>
            </div>
            ${lastRead}
            <div class="formats-and-percentage">
            <!-- put your SVG icons here based on book.medium if you want -->
            <p>${pct}%</p>
            </div>
        </div>
        </a>`;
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
            console.log("FOUND NEW BOOK!!");
            const html = buildBookHTML(book, i);
            container.insertAdjacentHTML('beforeend', html);
        }
        });
    } catch (err) {
        console.error('Failed to load new books:', err);
    }
    }

    // initial load
    fetchNewBooks();

    // optional: poll every minute
    setInterval(fetchNewBooks, 5_000);

    // --- BOOK MULTI-SELECTION--- ///

    const grid = document.getElementById('library-grid');
    const toggleBtn = document.getElementById('select-mode-btn');
    const tiles = grid.querySelectorAll('.rounded-rectangle');
    const multiEditBtn = document.getElementById("multi-edit-modal-btn");
    const selectAll = document.getElementById("select-all-btn");
    let selectionMode = false;
    var selectedIds = new Set();

    // 1) toggle selection mode on/off
    toggleBtn.addEventListener('click', () => {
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
    });

    multiEditBtn.addEventListener('click', () => {
        if (Array.from(selectedIds).length === 1) {
            openModal(Array.from(selectedIds)[0]);
        } else
            if (Array.from(selectedIds).length > 0) {
                if (Array.from(selectedIds).length === 2) {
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
                        fetch(`/merge/?${qs}`, {
                            method: 'POST',
                            headers: {
                                'X-CSRFToken': csrfToken,
                            }
                        }).then(res => {
                            if (!res.ok) throw new Error(`HTTP ${res.status}`);

                            if (res.ok) {
                                window.location.reload();
                            }
                        })
                            .then(data => {
                                console.log('Server response:', data);
                            })
                            .catch(err => {
                                console.error('Fetch error:', err);
                            });
                        closeAnyModal();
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

        document.getElementById("multi-modal-titles-selected").innerText = selectedTitles;
        if (Array.from(selectedIds).length === 0) {
            multiEditBtn.disabled = true;
        }
    }

    selectAll.addEventListener('click', () => {
        selectAll.classList.toggle('cancel');
        console.log("Selected: ", Array.from(selectedIds).length, " - Tile Count: ", tiles.length);
        if (Array.from(selectedIds).length === 0) {
            selectAll.innerText = "Select None";
        } else if (Array.from(selectedIds).length === tiles.length) {
            selectAll.innerText = "Select All";
        } else {
            selectAll.innerText = "Select Inverse";
        }

        tiles.forEach(tile => {
            selectTile(tile);
        });
    });

    // 2) tile click handler
    tiles.forEach(tile => {
        tile.addEventListener('click', event => {
            if (!selectionMode) return;         // in normal mode, let the <a> do its thing
            event.preventDefault();             // stop navigation

            selectTile(tile);

            //console.log('currently selected:', Array.from(selectedIds));
            selectAll.innerText = "Select Inverse";
            if (Array.from(selectedIds).length === tiles.length) {
                selectAll.innerText = "Select None";
            }
        });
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
                window.location.reload();
            }).catch(err => console.error(err));
        });
    });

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

    overlay.addEventListener('click', function (e) {
        closeAnyModal();
    });

    function openModal(bookId) {
        let modal = document.getElementById('modal-' + bookId);
        overlay.style.display = 'block';
        modal.style.display = 'block';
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


    function closeAnyModal() {
        let modals = document.querySelectorAll('.modal');
        overlay.style.display = 'none';
        modals.forEach(modal => {
            modal.style.display = 'none';
        });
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
                    // This breaks bulk deletion as it is triggered on the first response, thus cancelling remaining unsent fetches...
                    if (quantity === "single") {
                        window.location.reload();
                    } else {
                        currentlySelectedToDeleteCount = currentlySelectedToDeleteCount - 1;
                        if (currentlySelectedToDeleteCount === 0) {
                            window.location.reload();
                        }
                    }
                } else {
                    console.error("Error deleting the book:", response.statusText);
                }
            })
            .catch(error => {
                console.error("Error with the request:", error);
            });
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
