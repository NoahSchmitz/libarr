import { downloadAudio } from './downloadManager.js';
// epub.js code modeled partly around sample code from: https://futurepress.github.io/epub.js/examples/spreads.html

// Helper: determine device type by window width
function getDeviceType() {
    const PHONE_MAX = 720;
    const TABLET_MAX = 850;
    const LARGE_TABLET = 1200;
    // const LARGE_TABLET
    const width = window.innerWidth;
    if (width < PHONE_MAX) {
        return "phone";
    } else if (width < TABLET_MAX) {
        return "tablet";
    } else if (width < LARGE_TABLET) {
        return "largeTablet";
    } else {
        return "desktop";
    }
}

// ugh more globals lol
var playing = false;
let rendition;
var currentEOP = undefined;
var currentBOP = undefined;
var cuesProcessed = false;

// const DB_NAME = 'epubDB';
// const STORE_NAME = 'epubs';
// const DEFAULT_KEY = 'cacheFirstEpub';


// async function openDB() {
//     return new Promise((resolve, reject) => {
//         const req = indexedDB.open(DB_NAME, 1);
//         req.onupgradeneeded = e => {
//             const db = e.target.result;
//             if (!db.objectStoreNames.contains(STORE_NAME)) {
//                 db.createObjectStore(STORE_NAME);
//             }
//         };
//         req.onsuccess = e => resolve(e.target.result);
//         req.onerror = e => reject(e.target.error);
//     });
// }

// async function getFromCache(db, key = DEFAULT_KEY) {
//     return new Promise((resolve, reject) => {
//         const tx = db.transaction(STORE_NAME, 'readonly');
//         const req = tx.objectStore(STORE_NAME).get(key);
//         req.onsuccess = () => resolve(req.result || null);
//         req.onerror = () => reject(req.error);
//     });
// }

// async function saveToCache(db, blob, key = DEFAULT_KEY) {
//     return new Promise((resolve, reject) => {
//         const tx = db.transaction(STORE_NAME, 'readwrite');
//         const store = tx.objectStore(STORE_NAME);
//         store.put(blob, key);
//         tx.oncomplete = () => resolve();
//         tx.onerror = () => reject(tx.error);
//     });
// }


// async function fetchBlobCacheFirst(url, key) {
//     const db = await openDB();
//     let blob = await getFromCache(db, key);
//     if (blob) {
//         console.log('🎉 Loaded file from cache for', key);
//         return blob;
//     }

//     console.log('🔄 Cache miss for', key, '— fetching from network:', url);
//     const resp = await fetch(url);
//     if (!resp.ok) {
//         console.log(`Network error: ${resp.status}`);
//         // you might want to throw here, or return null
//         return null;
//     }

//     // check the Content-Length header first
//     const len = resp.headers.get('Content-Length');
//     if (len !== null && Number(len) === 0) {
//         console.warn('⚠️  Empty response (Content-Length = 0), not caching.');
//         return await resp.blob();  // or return null
//     }

//     blob = await resp.blob();

//     // check the actual blob size
//     if (blob.size < 1000) {
//         console.warn('⚠️  Fetched empty blob, skipping cache save for', key);
//         return blob;
//     }

//     // only non-empty blobs get cached
//     await saveToCache(db, blob, key);
//     console.log('💾 Fetched and saved file to cache under', key);
//     return blob;
// }

const ebookLocationCFI = document.getElementsByName('ebook_location')[0].content;
const raw = (ebookLocationCFI && ebookLocationCFI !== "None") ? ebookLocationCFI : 0;
// Normalize it:
const hasValidCFI = typeof raw === "string"
    && raw.length > 0
    && raw !== "null"
    && raw !== "None";
const saved = hasValidCFI ? raw : 0;

function formatTimeRemaining(time_remaining) {
    const time_remaining_p_tag = document.getElementById("time_remaining")
    if (time_remaining > 3600) {
        // convert to hours, then round to nearest whole number
        const hours = Math.round(time_remaining / 3600);
        time_remaining_p_tag.innerHTML = `~${hours} hrs remaining`;
    } else if (time_remaining > 300) {
        // convert to minutes, then round to nearest whole number
        const minutes = Math.round(time_remaining / 60);
        time_remaining_p_tag.innerHTML = `~${minutes} mins remaining`;
    } else {
        time_remaining_p_tag.innerHTML = `< 5 mins remaining`;
    }
}
const time_remaining_on_pageload = document.getElementsByName("time_remaining")[0].content;
if (time_remaining_on_pageload && time_remaining_on_pageload != "-1" && time_remaining_on_pageload != "None") {
    formatTimeRemaining(time_remaining_on_pageload)
}

// Hide the popup.
function hidePopup() {
    // Reference to the popup element
    const popup = document.getElementById('textPopup');
    popup.style.display = 'none';
    document.getElementById("definition").style.display = 'none';
}

function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    toast.classList.remove('hidden');

    setTimeout(() => {
        toast.classList.remove('show');
        toast.classList.add('hidden');
    }, 3000);
}

// const metaFilepath = document.querySelector("meta[name='epub-src-url']");
// let bookFilepath = "None"
// if (metaFilepath) {
//     bookFilepath = metaFilepath.content;
// }
const bookFilepath = document.getElementsByName('bookFilepath')[0].content;

if (bookFilepath && bookFilepath !== "None") {
    console.log("Loading epub from:", bookFilepath, "with cache key:", bookFilepath);
    // const epubBlob = await fetchBlobCacheFirst(bookFilepath, bookFilepath);
    // const book = ePub(epubBlob);
    const book = ePub(bookFilepath);

    document.querySelector("main").style.paddingTop = "0rem";
    document.querySelector("body").style.overflow = "clip";

    console.log("Document loaded, setting up event listeners...");
    document.getElementsByTagName("body")[0].addEventListener("click", (e) => {
        //console.log("Clicked on body: ", e.target);
        // Hide the popup if it is currently displayed
        if (!document.getElementById("textPopup").contains(e.target) && !e.target.classList.contains("dict-link")) {
            //console.log("hiding popup...");
            hidePopup();
        }
    });

    const audioFilepath = document.getElementsByName('audioFilepath')[0].content;
    if (audioFilepath) {
        var mapping = await fetchAudioMapping(audioFilepath.split('.m4b')[0] + '.json');
    }

    // Loosley based around/inspired by: https://intity.github.io/epub-js/examples/layout.html
    const minSpreadWidthInput = document.getElementById("minSpreadWidth");
    const directionSelect = document.getElementById("direction");

    function determineSpread() {
        const viewer = document.getElementById("viewer");
        const divider = document.getElementById("divider");
        const custom_epub_default = document.getElementsByName('custom-epub-default')[0].content;
        if (window.innerWidth > window.innerHeight) {
            //console.log("Landscape!");
            rendition.spread("auto", 0);
            divider.style.display = "block";
            if (custom_epub_default != "true") {
                viewer.style.backgroundImage = "var(--background-split-page)";
            }
        } else {
            //console.log("Portrait!");
            if (window.innerWidth < minSpreadWidthInput.value) {
                rendition.spread("none", 0);
                divider.style.display = "none";
                viewer.style.backgroundImage = "none";
            } else {
                rendition.spread("auto", 0);
                divider.style.display = "block";
                if (custom_epub_default != "true") {
                    viewer.style.backgroundImage = "var(--background-split-page)";
                }
            }
        }
    }

    // When the book is ready, setup, display, and define navigation gui and buttons
    book.ready.then(() => {
        const bookId = document.getElementsByName('book_id')[0].content;
        async function fetchOrGenerateLocations(bookId) {
            var locations = undefined
            // Make the GET request
            fetch(`/locations/${bookId}/`, {
                method: 'GET',  // Specify the request method as GET
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRFToken': getCSRFToken()
                },
            })
                .then(response => {
                    if (!response.ok) {
                        throw new Error('Network response was not ok');
                    } else if (response.status == 204) {
                        return
                    } else if (response.status == 200) {
                        return response.json();  // Parse the JSON response
                    }

                })
                .then(data => {
                    locations = data
                    if (locations) {
                        book.locations.load(locations)
                    } else {
                        book.locations.generate(1600).then(locations => {
                            fetch(`/locations/${bookId}/`, {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'X-CSRFToken': getCSRFToken(),
                                },
                                body: book.locations.save() // Convert the data to JSON
                            }).then(response => {
                                if (!response.ok) {
                                    throw new Error('Network response was not oaky')
                                }
                            })
                        })
                    }
                })
                .catch(error => {
                    console.error('Error fetching or sending locations:', error);
                });

        }
        fetchOrGenerateLocations(bookId);

        const header = document.querySelector("header");
        header.style.backgroundColor = "transparent"
        document.getElementById("navigation").style.display = "none";

        const flowSelect = document.getElementById("flow");
        const layoutSelect = document.getElementById("layout");
        const spreadSelect = document.getElementById("spread");
        // console.log("Spread: ", spreadSelect.value, " - Layout: ", layoutSelect.value, " - Flow: ", flowSelect.value);
        // Render book to veiwer div
        //console.log("▶︎ spine length ➞", book.spine.spineItems.length);
        //console.log("▶︎ spine hrefs  ➞", book.spine.spineItems.map(i => i.href));
        //console.log("▶︎ saved ➞", saved, typeof saved);
        rendition = book.renderTo("viewer", {
            width: "100%",
            height: "100%",
            flow: flowSelect.value ? flowSelect.value : "paginated",
            // layout: layoutSelect.value ? layoutSelect.value : "reflowable",
        });

        let theme_list = "Classic-Light, Modern-Light, Modern-Dark, Classic-Dark, Urban-Fog, Paperwhite, Void-Luminescence, Ocean-Depths, \
                    Emerald-Canopy, Twilight-Bloom, Frosted-Horizon, Sunset-Marina, Skyline-Mist, Velvet-Dusk, Meadow-Breeze, Golden-Ember, \
                    Seafoam-Serenity, Desert-Mirage, Golden-Harvest, Stormy-Harbor, Charcoal-Ember, Sunlit-Blush, Autumn-Fog".split(", ");
        theme_list.forEach(theme => {
            rendition.themes.register(theme, "/static/css/injected.css");
        });



        var inputElement = document.getElementById("input");

        // OFFLINE MODE
        // inputElement.addEventListener('change', function (e) {
        //     console.log("file input changed");
        //     var file = e.target.files[0];
        //     if (window.FileReader) {
        //         var reader = new FileReader();
        //         reader.onload = function openBook(e) {
        //     var bookData = e.target.result;

        //     book.open(bookData);
        //     rendition = book.renderTo("viewer", {
        //         width: "100%",
        //         height: "100%",
        //         flow: flowSelect.value ? flowSelect.value : "paginated",
        //         // layout: layoutSelect.value ? layoutSelect.value : "reflowable",
        //     });

        //     rendition.display();
        // };
        //         reader.readAsArrayBuffer(file);
        //     }
        // });

        // TODO load saved settings on page-load (besides font)



        // Function to collect current control values
        function collectDisplaySettings() {
            return {
                font_size: parseInt(document.getElementById('font-size').value, 10),
                font_family: document.getElementById('font-fam').value,
                leading: parseFloat(document.getElementById('leading').value) || null,
                layout: document.getElementById('layout').value,
                flow: document.getElementById('flow').value,
                spread: document.getElementById('spread').value,
                min_spread_width: parseInt(document.getElementById('minSpreadWidth').value, 10),
                direction: document.getElementById('direction').value,
                synced_word_style: document.querySelector('input[name="synced-word"]:checked').value
            };
        }

        // Attach to Done/Save button
        document.getElementById("donewsettings").addEventListener('click', async () => {
            closeModal();
            const payload = collectDisplaySettings();
            const bookId = document.getElementsByName('book_id')[0].content;
            const csrfToken = document.querySelector('[name=csrfmiddlewaretoken]').value;
            console.log(bookId)
            try {
                const response = await fetch(`/player/display-settings/${bookId}/`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-CSRFToken': csrfToken,
                    },
                    body: JSON.stringify(payload)
                });

                if (!response.ok) {
                    const err = await response.json();
                    console.error('Save failed:', err);
                    // alert('Failed to save settings.');
                    return;
                }

                // alert('Settings saved successfully!');
                console.log('Settings saved successfully!');
            } catch (error) {
                console.error('Network error:', error);
                // alert('Could not communicate with server.');
            }
        });


        let settingsBtn = document.getElementById("ebook-settings-btn");
        let modal = document.getElementById("modal");
        const settingsOverlay = document.getElementById("settings-overlay")
        settingsBtn.addEventListener("click", function (params) {
            settingsOverlay.style.display = 'block';
            modal.style.display = 'flex';
        });
        const textSearchResults = document.getElementById("search-results");
        settingsOverlay.addEventListener('click', closeModal);
        settingsOverlay.addEventListener('click', closeModal);
        function closeModal() {
            settingsOverlay.style.display = 'none';
            modal.style.display = 'none';
            settingsOverlay.style.display = 'none';
            textSearchResults.innerHTML = '';
        }

        const textSearchBtn = document.getElementById("search-button");
        textSearchBtn.addEventListener("click", function (e) {
            e.preventDefault();
            const modal = document.getElementById("modal");
            const settingsOverlay = document.getElementById("settings-overlay")
            const textSeachBar = document.getElementById("text-search-bar");
            settingsOverlay.style.display = 'block';
            modal.style.display = 'flex';
            doSearch(textSeachBar.value).then(results => {
                if (results.length === 0) {
                    const p = document.createElement('p');
                    p.textContent = "No Results Found 😞";
                    textSearchResults.appendChild(p);
                }
                results.forEach(result => {
                    // Create an anchor element
                    const link = document.createElement('a');
                    link.href = "#"; // Prevent default link navigation
                    link.textContent = result.excerpt;

                    link.addEventListener('click', (event) => {
                        event.preventDefault(); // Prevent page jump
                        rendition.display(result.cfi);
                        closeModal();
                    });

                    // Append the link to the results div
                    textSearchResults.appendChild(link);

                    // Line break for spacing
                    textSearchResults.appendChild(document.createElement('br'));
                    textSearchResults.appendChild(document.createElement('br'));
                });
                textSearchResults.style.display = "block";
            })
        })
        function doSearch(q) {
            return Promise.all(
                book.spine.spineItems.map(item => item.load(book.load.bind(book)).then(item.find.bind(item, q)).finally(item.unload.bind(item)))
            ).then(results => Promise.resolve([].concat.apply([], results)));
        };

        // --- PAGE TURN CONTROLS ---
        const next = document.getElementById("next");
        next.addEventListener("click", function (e) {
            book.package.metadata.direction === "rtl" ? rendition.prev() : rendition.next();
            e.preventDefault();
        }, false);
        prev.addEventListener("click", function (e) {
            book.package.metadata.direction === "rtl" ? rendition.next() : rendition.prev();
            e.preventDefault();
        }, false);
        var keyListener = function (e) {
            // Left Key
            if ((e.keyCode || e.which) == 37) {
                book.package.metadata.direction === "rtl" ? rendition.next() : rendition.prev();
            }
            // Right Key
            if ((e.keyCode || e.which) == 39) {
                book.package.metadata.direction === "rtl" ? rendition.prev() : rendition.next();
            }
        };

        // -- HIDE/SHOW EPUB HEADER/NAV &/or POPUP ---
        rendition.on("keyup", keyListener);
        document.addEventListener("keyup", keyListener, false);
        rendition.on("click", function (contents, e) {
            const popup = document.getElementById('textPopup');
            // console.log("Clicked on rendition, contents: [", contents, "]");
            // Hide the popup if it is currently displayed)
            let selection = contents.view.window.getSelection();
            //console.log("selection type: [", selection.type, "]");
            if (selection.type === "Caret" && popup && popup.style.display === "flex" && !popup.contains(e.target)) {
                //console.log("Hiding popup on click");
                hidePopup();
            } else {
                const header = document.querySelector("header");
                const timeRemaining = document.getElementById("time_remaining");
                if (document.getElementById("navigation").style.display === "flex") {
                    //console.log("shown, hiding...");
                    header.style.backgroundColor = "transparent";
                    header.style.boxShadow = "none";
                    document.getElementById("navigation").style.display = "none";
                    timeRemaining.style.alignSelf = "start";
                    timeRemaining.style.opacity = "0.5";
                } else {
                    //console.log("hidden, showing...");
                    header.style.backgroundColor = "rgba(var(--background-color), .95)"
                    header.style.boxShadow = "var(--custom-drop-shadow)";
                    document.getElementById("navigation").style.display = "flex";
                    if (getDeviceType() === "desktop") {
                        timeRemaining.style.alignSelf = "unset";
                        timeRemaining.style.opacity = "1.0";
                    } else {
                        timeRemaining.style.opacity = "0";
                    }
                }
            }
        });
        function bookmark(selectedText, cfiRange) {
            // Get the selected text and add it as a bookmark option
            book.getRange(cfiRange).then(function (range) {
                if (range) {
                    var displayText = "B- " + selectedText.slice(0, 20);
                    var option = document.createElement('option');
                    option.textContent = displayText;
                    option.value = cfiRange;
                    // Append the option to the bookmarks dropdown
                    document.getElementById('bookmarks').appendChild(option);
                    saveTitleLocation('bookmark', cfiRange, displayText);
                }
            });
            hidePopup();
        }


        function removeTitleLocation(bookmark_type, cfiRange) {
            const bookId = document.getElementsByName('book_id')[0].content;
            var data = new FormData();
            data.append('csrfmiddlewaretoken', getCSRFToken());
            data.append('text_location', cfiRange);
            data.append('bookmark_type', bookmark_type);
            navigator.sendBeacon(`/books/delete-bookmark/${bookId}/`, data);
        }

        function removeBookmarksOnPage() {
            let bkmrkToDelete = []
            Array.from(document.getElementById('bookmarks').options).forEach(function (annotation) {
                var cfi = annotation.value;
                let epub_location = new ePub.CFI();
                if (cfi && cfi !== "Bookmarks") {
                    // Check if the option text starts with "B-"
                    if (annotation.textContent.trim().indexOf("B-") === 0) {
                        let after_page_start = epub_location.compare(cfi, rendition ? rendition.currentLocation().start.cfi : null);
                        let before_page_end = epub_location.compare(rendition ? rendition.currentLocation().end.cfi : null, cfi);
                        if (after_page_start && before_page_end) {
                            console.log("No bkmrk on page");
                        } else {
                            bkmrkToDelete.push(annotation)
                        }
                    }
                }
            });
            const bookmarkList = document.getElementById('bookmarks');
            bkmrkToDelete.forEach(function (bookmark) {
                for (var i = 0; i < bookmarkList.length; i++) {
                    if (bookmarkList.options[i].value == bookmark.value) {
                        if (bookmarkList.options[i].textContent.trim().indexOf("B-") === 0) {
                            rendition.annotations.remove(bookmarkList.options[i].value, "bookmark");
                            removeTitleLocation("bookmark", bookmarkList.options[i].value)
                        }
                        bookmarkList.remove(i);
                    }
                }
            });
            return;
        }
        const bookmarkButton = document.getElementById("bookmark-page");
        var notBookmarked = document.getElementById("not-bookmarked");
        var isBookmarked = document.getElementById('is-bookmarked');
        function pageIsBookmarked() {
            // Bookmarked
            isBookmarked.style.display = "block";
            notBookmarked.style.display = "none";
        }
        function pageIsNotBookmarked() {
            // Bookmarked
            notBookmarked.style.display = "block";
            isBookmarked.style.display = "none";
            removeBookmarksOnPage();
        }
        bookmarkButton.addEventListener("click", function () {
            if (isBookmarked.style.display !== "block") {
                // Bookmarked
                pageIsBookmarked();
                bookmark(("" + rendition ? Math.floor(rendition.currentLocation().start.percentage * 100) + "%" : null), rendition ? rendition.currentLocation().start.cfi : null)
            } else {// Not Bookmarked
                pageIsNotBookmarked();
            }
        });

        // Helper function to send bookmark/highlight data to the backend (TitleLocation model)
        function saveTitleLocation(bookmark_type, cfiRange, displayText) {
            var data = new FormData();
            data.append('csrfmiddlewaretoken', getCSRFToken());
            data.append('text_location', cfiRange);
            data.append('location_text_snippet', displayText)
            data.append('bookmark_type', bookmark_type);
            // Include dummy values for these fields if needed
            data.append('audio_location', 0);
            data.append('progress_percentage', 0);
            const bookId = document.getElementsByName('book_id')[0].content;
            navigator.sendBeacon(`/bookmarks${bookId}/`, data);
        }

        // Hide Next/Prev if at beggining or end
        rendition.on("relocated", function (location) {
            //console.log('RELOCATED: ', location);
            var toc = document.getElementById("toc");
            toc.selectedIndex = 0;
            // function updateEndOfPage(location) {
            currentEOP = location.end.cfi;
            currentBOP = location.start.cfi;
            //console.log('New EOP: ' + currentEOP.toString());
            // }
            // updateEndOfPage(location);
            var next = book.package.metadata.direction === "rtl" ? document.getElementById("prev") : document.getElementById("next");
            var prev = book.package.metadata.direction === "rtl" ? document.getElementById("next") : document.getElementById("prev");

            if (location.atEnd) {
                next.style.visibility = "hidden";
            } else {
                next.style.visibility = "visible";
            }

            if (location.atStart) {
                prev.style.visibility = "hidden";
            } else {
                prev.style.visibility = "visible";
            }

            let currentPageIsBookmark = false;
            // Is Bookmark after page start, but before end?
            Array.from(document.getElementById('bookmarks').options).forEach(function (annotation) {
                var cfi = annotation.value;
                let epub_location = new ePub.CFI();
                if (cfi && cfi !== "Bookmarks") {
                    // Check if the option text starts with "H-"
                    if (annotation.textContent.trim().indexOf("B-") === 0) {
                        let after_page_start = epub_location.compare(cfi, rendition ? rendition.currentLocation().start.cfi : null);
                        let before_page_end = epub_location.compare(rendition ? rendition.currentLocation().end.cfi : null, cfi);
                        if (after_page_start && before_page_end) {
                            //console.log("No bkmrk on page");
                        } else {
                            currentPageIsBookmark = true;

                        }
                    }
                }
            })

            if (currentPageIsBookmark) {
                pageIsBookmarked();
            } else {
                pageIsNotBookmarked();
            }

            try {
                update_last_read_position();
            } catch (error) {
                pass;
            }
        });

        function playAudioAtCfi(cfiRange) {
            audio.currentTime = updateAudioTimestampFromTextLocation(cfiRange, mapping) - 1;
            hidePopup();
        }

        function copySelection(selectedText) {
            navigator.clipboard.writeText(selectedText);
            hidePopup();
            showToast(`"${selectedText.slice(0, 200)}" copied to clipboard`);
        }

        // Function to call the dictionary API for the selected word.
        function queryDictionary(word) {
            const definitionElement = document.getElementById("definition");
            const container = document.getElementById("definition-details");
            container.innerHTML = `<p>Loading…</p>`;

            fetch('/define/' + encodeURIComponent(word))
                .then(res => {
                    if (!res.ok) {
                        throw new Error(`No entry found for “${word}”`);
                    }
                    return res.json();
                })
                .then(entry => {
                    container.innerHTML = '<summary style="margin-bottom: 1rem">Definition:</summary>';
                    const key = word.toUpperCase();

                    // Title
                    const titleEl = document.createElement('h3');
                    titleEl.textContent = key;
                    container.appendChild(titleEl);

                    // Meanings
                    if (Array.isArray(entry.MEANINGS) && entry.MEANINGS.length) {
                        entry.MEANINGS.forEach(([pos, def, synonyms, examples]) => {
                            const block = document.createElement('div');
                            block.classList.add('meaning');

                            // Part of speech + definition
                            const defEl = document.createElement('p');
                            defEl.innerHTML = `<strong>${pos}:</strong> ${def}`;
                            block.appendChild(defEl);

                            // inline examples
                            if (examples && examples.length) {
                                const exEl = document.createElement('p');
                                exEl.textContent = 'Example: ' + examples.join('; ');
                                block.appendChild(exEl);
                            }

                            container.appendChild(block);
                        });
                    }

                    // Helper to build a clickable link that re-queries
                    function makeLink(w) {
                        const a = document.createElement('a');
                        a.textContent = w;
                        a.href = '#';
                        a.classList.add("dict-link")
                        a.addEventListener('click', e => {
                            e.preventDefault();
                            queryDictionary(w);
                        });
                        return a;
                    }

                    // Synonyms
                    if (Array.isArray(entry.SYNONYMS) && entry.SYNONYMS.length) {
                        const synLine = document.createElement('p');
                        synLine.innerHTML = '<strong>Synonyms:</strong> ';
                        entry.SYNONYMS.forEach((syn, i) => {
                            synLine.appendChild(makeLink(syn));
                            if (i < entry.SYNONYMS.length - 1) {
                                synLine.appendChild(document.createTextNode(', '));
                            }
                        });
                        container.appendChild(synLine);
                    }

                    // Antonyms
                    if (Array.isArray(entry.ANTONYMS) && entry.ANTONYMS.length) {
                        const antLine = document.createElement('p');
                        antLine.innerHTML = '<strong>Antonyms:</strong> ';
                        entry.ANTONYMS.forEach((ant, i) => {
                            antLine.appendChild(makeLink(ant));
                            if (i < entry.ANTONYMS.length - 1) {
                                antLine.appendChild(document.createTextNode(', '));
                            }
                        });
                        container.appendChild(antLine);
                    }
                    definitionElement.style.display = 'block';
                    container.style.display = 'block';
                    const popup = document.getElementById('textPopup');
                    // Pre-emptively adjust definition popup to left for wide element
                    const viewer = document.getElementById("viewer");
                    const viewerBounds = viewer.getBoundingClientRect();
                    const minX = viewerBounds.left;
                    let x;
                    if (getDeviceType() != "desktop") {
                        x = minX;
                    } else {
                        x = popup.getBoundingClientRect().x;
                    }
                    adjustPopupPlacement(x, popup.getBoundingClientRect().y);
                })
                .catch(err => {
                    container.innerHTML = `<p style="color:red;">${err.message}</p>`;
                    definitionElement.style.display = 'block';
                });
        }

        // Function to open a Wikipedia search for the selected word.
        function searchWikipedia(word) {
            const url = 'https://en.wikipedia.org/wiki/Special:Search?search=' + encodeURIComponent(word);
            window.open(url, '_blank');
            hidePopup();
        }

        function saveHighlight(selectedText, cfiRange) {
            // This does the epub.js built in highlighting
            rendition.annotations.highlight(cfiRange, {}, function (e) {
                this.addEventListener('click', function (e) {
                    //console.log("highlight clicked", e.target);
                    e.preventDefault();
                    showPopup(e.target.getBoundingClientRect().left, e.target.getBoundingClientRect().bottom, "clickedhighlight", cfiRange);
                });

            });

            // Get the selected text and add it as a highlight option
            book.getRange(cfiRange).then(function (range) {
                if (range) {
                    var text = range.toString();
                    var displayText = "H- " + text.slice(0, 20);
                    var option = document.createElement('option');
                    option.textContent = displayText;
                    option.value = cfiRange;
                    //console.log("Saving highlight: ", displayText, " at ", cfiRange);
                    // Append the option to the bookmarks dropdown
                    document.getElementById('bookmarks').appendChild(option);
                    saveTitleLocation('highlight', cfiRange, displayText);
                }
            });

            hidePopup();
        }

        function removeHighlight(cfi) {
            rendition.annotations.remove(cfi, "highlight");
            removeTitleLocation("highlight", cfi);

            const highlightList = document.getElementById('bookmarks');

            for (var i = 0; i < highlightList.length; i++) {
                if (highlightList.options[i].value == cfi) {
                    highlightList.remove(i);
                }
            }
            hidePopup();
        }

        // Update the button actions based on the current selected text.
        function updateButtons(selectedText, cfiRange) {
            const defineBtn = document.getElementById('defineBtn');
            const wikiBtn = document.getElementById('wikiBtn');
            const highlightBtn = document.getElementById('highlightBtn');
            // const bookmarkBtn = document.getElementById('bookmarkBtn');
            const copyBtn = document.getElementById('copyBtn');
            const audioSyncBtn = document.getElementById('audio-sync-btn');
            const removeHighlightBtn = document.getElementById("removeHighlightBtn");
            //console.log("Updating buttons for: [", selectedText.trim(), "] : ", cfiRange);
            if (selectedText.trim() === "clickedhighlight") {
                //console.log("No text selected, show highlight deletion!");
                defineBtn.style.display = "none";
                wikiBtn.style.display = "none";
                copyBtn.style.display = "none";
                highlightBtn.style.display = "none";
                removeHighlightBtn.style.display = "block";

                removeHighlightBtn.onclick = () => removeHighlight(cfiRange);
            }
            else {
                defineBtn.style.display = "block";
                wikiBtn.style.display = "block";
                copyBtn.style.display = "block";
                highlightBtn.style.display = "block";
                removeHighlightBtn.style.display = "none";

                defineBtn.onclick = () => queryDictionary(selectedText);
                wikiBtn.onclick = () => searchWikipedia(selectedText);
                highlightBtn.onclick = () => saveHighlight(selectedText, cfiRange);
                copyBtn.onclick = () => copySelection(selectedText);
            }
            if (audioSyncBtn) {
                audioSyncBtn.onclick = () => playAudioAtCfi(cfiRange);
            }
        }

        // Display the popup at the given coordinates.
        function showPopup(x, y, selectedText, cfiRange) {
            //console.log(selectedText, " : ", cfiRange);
            document.getElementById("definition-details").innerHTML = '<summary style="display: none"></summary>';
            if (selectedText.trim().length > 1) {
                updateButtons(selectedText, cfiRange);
                // Subtract 85px to place *above* word, not bellow
                adjustPopupPlacement(x, y - 85);
            }
        }

        function adjustPopupPlacement(x, y) {
            //console.log("Adjusting popup location...");
            const viewer = document.getElementById("viewer");
            const popup = document.getElementById('textPopup');
            //Start the popup above text in the top left corner aobve selection
            popup.style.left = x + 'px';
            popup.style.top = y + 'px';
            popup.style.display = 'flex';

            const viewerBounds = viewer.getBoundingClientRect();
            const minX = viewerBounds.left;
            const maxX = viewerBounds.right;
            const maxY = viewerBounds.bottom;
            //console.log("Max x: ", maxX, ", Max y: ", maxY);
            //console.log("Min x: ", minX);

            let popupBounds = popup.getBoundingClientRect();
            let rightX = popupBounds.right;
            let bottomY = popupBounds.bottom;
            // console.log("Popup right x: ", rightX, ", Popup bottom y: ", bottomY)

            popup.style.display = 'none';
            let leftX = x;
            let topY = y;

            if (rightX > maxX) {
                leftX = leftX - (rightX - maxX);
            }
            // If bottom overflows, shift up, clamping at 0
            if (bottomY > maxY) {
                topY = topY - (bottomY - maxY);
                if (topY < 0) {
                    topY = 0;
                }
            }
            popup.style.left = leftX + 'px';
            popup.style.top = topY + 'px';
            popup.style.display = 'flex';
        }
        rendition.on("selected", function (cfiRange, contents, e) {
            setTimeout(() => {
                document.querySelector('iframe').contentWindow.document.oncontextmenu = function () {
                    return false;
                };
                // Get the Selection object from the iframe's window
                const selection = contents.window.getSelection();

                const getRect = (target, frame) => {
                    const rect = target.getBoundingClientRect()
                    const viewElementRect =
                        frame ? frame.getBoundingClientRect() : { left: 0, top: 0 }
                    const left = rect.left + viewElementRect.left
                    const right = rect.right + viewElementRect.left
                    const top = rect.top + viewElementRect.top
                    const bottom = rect.bottom + viewElementRect.top
                    return { left, right, top, bottom }
                }

                // If there is a valid selection
                if (selection && selection.rangeCount > 0) {
                    const selectedText = selection.toString();

                    const range = selection.getRangeAt(0)
                    const { left, right, top, bottom } = getRect(range, contents.document.defaultView.frameElement)
                    //console.log(left, right, top, bottom);

                    showPopup(left, bottom, selectedText, cfiRange);
                }
            }, 10);
        });


        function get_percentage_progress(audio_player, rendition) {
            // Calculate audio progress
            let audio_progress = 0
            if (audio_player) {
                const audioDuration = audio?.duration ?? 0;
                const total_length = audioDuration ? audioDuration : 1
                const current_time = audio_player.currentTime ? audio_player.currentTime : 0
                audio_progress = Number(current_time / total_length * 100)
            }

            let epub_progress = 0
            if (rendition) {
                try {
                    epub_progress = book.locations.percentageFromCfi(rendition.currentLocation().start.cfi) * 100;
                } catch (error) {
                    console.log("error loading cfi: ", error);
                }
            }

            const total_progress = Math.max(epub_progress, audio_progress)
            return total_progress

        }

        async function update_last_read_position() {
            //console.log("Updating last read position...");
            let EpubCFI = new ePub.CFI();
            const last_read_data = new FormData();
            last_read_data.append('csrfmiddlewaretoken', getCSRFToken());
            let timestamp = audio ? audio.currentTime : null;
            let audioTimestampToCFI = undefined;
            let epubLoc = null;

            try {
                epubLoc = rendition ? rendition.currentLocation().start.cfi : null;
            } catch (error) {
                console.log("Error retrieving cfi: ", error);
            }

            if (audio) {
                if (book && book !== null) {
                    const trackElement = document.getElementById('textTrack');
                    //console.log("audio/text loaded, determining which is ahead...");
                    // Is audiostamp ahead of text?
                    if (trackElement) {
                        audioTimestampToCFI = CfiFromTimestamp(trackElement.track, timestamp);
                    }
                    //console.log("Comparing epub: ", epubLoc, ", to audio: ", audioTimestampToCFI.split(',')[0] + audioTimestampToCFI.split(',')[1] + ')');
                    audioTimestampToCFI = (audioTimestampToCFI?.split(',') ?? []).slice(0, 2).join('') + ')';
                    if (EpubCFI.isCfiString(audioTimestampToCFI) === true) {
                        try {
                            if (EpubCFI.compare(epubLoc, audioTimestampToCFI) === -1) {
                                //console.log("audio is ahead of text!");
                                // If so, update text location to match
                                epubLoc = audioTimestampToCFI;
                            } else
                                // If not, then if the text location is ahead
                                if (EpubCFI.compare(epubLoc, audioTimestampToCFI) === 1) {
                                    //console.log("Text is ahead of audio!");
                                    // Update audio location to match
                                    try {
                                        timestamp = updateAudioTimestampFromTextLocation(epubLoc, mapping);
                                    } catch (error) {
                                        //console.error("Error updating audio timestamp from text location:", error);
                                        timestamp = 0; // Fallback to 0 if there's an error
                                    }
                                }
                        } catch (error) {

                        }

                    } else {
                        console.log("Invalid CFI string from audio timestamp:", audioTimestampToCFI);
                    }
                    console.log("Setting last read location from audio");
                    last_read_data.append('audio_location', timestamp);
                } else {
                    // Book not loaded, using audio
                    console.log("Setting last read location from audio");
                    last_read_data.append('audio_location', timestamp);
                }

            } else {
                last_read_data.append('audio_location', '0');
            }
            last_read_data.append('text_location', epubLoc);

            let curr_progress_percentage = get_percentage_progress(audio, rendition);

            last_read_data.append('progress_percentage', curr_progress_percentage);
            last_read_data.append('time_remaining', isFinite(document.getElementsByName("time_remaining")[0].content) ? document.getElementsByName("time_remaining")[0].content : -1)
            last_read_data.append('last_read_at', new Date().toISOString());

            try {
                //send http request to update database
                navigator.sendBeacon(`/progress/${document.getElementsByName('book_id')[0].content}/`, last_read_data);
            } catch (error) {
                console.log("Error sending progress update: ", error);
            }
        }

        let lastReadAt = Date.now();   // record a numeric timestamp
        let lastPercent = 0;            // progress % at last tick
        let estimateSecs = null;         // most recent estimate in seconds

        async function calculateTimeRemaining() {

            if (audio && !audio.paused && audio.duration) {
                const secsLeft = audio.duration - audio.currentTime;
                formatTimeRemaining(secsLeft);
                return;
            }

            const now = Date.now();
            const pct = get_percentage_progress(audio, rendition);   // 0–100
            const deltaP = pct - lastPercent;                           // % gained
            const deltaT = (now - lastReadAt) / 1000;                   // seconds elapsed

            if (deltaP > 0 && deltaT > 0) {
                const rate = deltaP / deltaT;                   // % per second
                const remainingPct = 100 - pct;
                estimateSecs = remainingPct / rate;
            }
            // update for next time:
            lastPercent = pct;
            lastReadAt = now;

            formatTimeRemaining(estimateSecs);
        }
        // loop to update user progress every 30 seconds in the database
        const updateInterval = 30000

        // 3 seconds
        // const updateInterval = 3000

        setTimeout(function () {
            //console.log("firing intervals after 30 seconds...");
            setInterval(calculateTimeRemaining, updateInterval)
            setInterval(update_last_read_position, updateInterval)
        }, updateInterval)

        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden") {
                calculateTimeRemaining()
                update_last_read_position();
            }
        });

        // Fallback handler – in case visibilitychange isn’t supported or doesn’t fire
        window.addEventListener("pagehide", () => {
            calculateTimeRemaining()
            update_last_read_position();
        });

        // END RENDITION HANDLERS
        const displayPromise = saved
            ? rendition.display(saved)
            : rendition.display();

        displayPromise.then(() => {
            // now the book is rendered, so apply fonts, etc
            const spreadSelect = document.getElementById("spread");
            const flowSelect = document.getElementById("flow");
            const layoutSelect = document.getElementById("layout");

            // Layout selection
            function setLayout(layoutStyle) {
                try {
                    console.log(layoutStyle)
                    if (layoutStyle === "pre-paginated") {
                        // Pre-paginated (fixed) layout
                        rendition.layout({ layoutStyle: "pre-paginated" });
                        rendition.spread("none", parseInt(minSpreadWidthInput.value));

                        flowSelect.disabled = true;
                        spreadSelect.disabled = true;
                    } else {
                        // Reflowable
                        rendition.layout({ layoutStyle });
                        flowSelect.disabled = false;
                    }
                } catch (error) {
                    console.log(error);
                }
            }

            // if (layoutSelect) {
            //     layoutSelect.onchange = (e) => {
            //         const name = e.target.value;
            //         if (name){
            //             setLayout(name);
            //         } 
            //     };
            // }

            if (spreadSelect) {
                rendition.spread(spreadSelect.value, parseInt(minSpreadWidthInput.value));
                // Spread width selection
                spreadSelect.onchange = (e) => {
                    rendition.spread(e.target.value, parseInt(minSpreadWidthInput.value));
                };
            }

            if (flowSelect) {
                // Flow mode selection
                flowSelect.onchange = (e) => {
                    const mode = e.target.value;
                    const divider = document.getElementById("divider");
                    rendition.flow(mode);

                    if (mode === "paginated") {
                        spreadSelect.disabled = false;
                        determineSpread();
                        // } else if (mode === "scrolled-doc") {
                        //     rendition.flow("scrolled-doc");
                        //     divider.style.display = "none"
                        //     rendition.resize("100%", viewer.clientHeight);
                        //     document.getElementsByClassName("epub-container")[0].style.width = "101%";
                    } else if (mode === "scrolled") {
                        rendition.flow("scrolled");
                        divider.style.display = "none"
                        rendition.resize("100%", viewer.clientHeight);
                        document.getElementsByClassName("epub-container")[0].style.width = "101%";
                    } else {
                        console.log("Unexpected Input!");
                        determineSpread();
                    }
                };
            }

            const viewer = document.getElementById("viewer");
            // Direction (ltr/rtl)
            directionSelect.onchange = (e) => {
                viewer.setAttribute("dir", e.target.value);
            };

            let fontValue = document.getElementById("font-value");
            let fontSize = document.getElementById("font-size");

            rendition.themes.register("/static/css/fonts.css");
            if (fontValue) {
                rendition.themes.fontSize(Math.trunc(fontValue.value) + '%')
                fontSize.value = Math.trunc(fontValue.value);

                fontValue.addEventListener("input", function () {
                    rendition.themes.fontSize(Math.trunc(fontValue.value) + '%')
                    fontSize.value = Math.trunc(fontValue.value);
                    //console.log(fontSize.value);
                    //console.log(fontValue.value);
                });
            }

            if (fontSize) {
                let value = Math.trunc(fontSize.value) + '%';
                rendition.themes.fontSize(value);
                fontValue.value = Math.trunc(fontSize.value);
                console.log("Setting font size to: ", value);
                fontSize.addEventListener("input", function () {
                    let value = Math.trunc(fontSize.value) + '%';
                    rendition.themes.fontSize(value);
                    console.log("Setting font size to: ", value);
                    fontValue.value = Math.trunc(fontSize.value);
                });
            }

            let fontSelect = document.getElementById('font-fam');
            if (fontSelect) {
                rendition.themes.font(fontSelect.value);
                fontSelect.addEventListener('change', function () {
                    console.log("changing font!");
                    rendition.themes.font(fontSelect.value);
                    //console.log(fontSize.value);
                    //console.log(fontValue.value);

                });
            }
            let leading = document.getElementById('leading');
            if (leading) {
                rendition.themes.override("line-height", leading.value);
                leading.addEventListener('change', function () {
                    rendition.themes.override("line-height", leading.value);
                    //console.log(leading.value);
                });
            }
        });


        // Clear cached book data. This method is being depreciated, should look into alternatives.
        window.addEventListener("unload", unloadBook);
        async function unloadBook() {
            try {
                if (rendition) {
                    await rendition.destroy(); // Detach and clean up the rendition
                    console.log("Rendition destroyed.");
                }
                if (book) {
                    await book.destroy(); // Clean up the book instance
                    console.log("Book destroyed.");
                }

                // Clear the container
                const container = document.getElementById("viewer");
                if (container) {
                    container.innerHTML = "";
                    console.log("Viewer container cleared.");
                }
            } catch (error) {
                console.error("Error while unloading the book:", error);
            }
        }

    }).then(() => {
        // Set the sidebar state by applying a CSS class
        // and saving the state in localStorage.
        function setSidebarState(state) {
            const sidebar = document.getElementById("sidebar");
            // Remove any previous state classes
            sidebar.classList.remove("sidebar-hidden", "sidebar-collapsed", "sidebar-expanded");
            if (state === "hidden") {
                sidebar.classList.add("sidebar-hidden");
            } else if (state === "collapsed") {
                sidebar.classList.add("sidebar-collapsed");
            } else if (state === "expanded") {
                sidebar.classList.add("sidebar-expanded");
            }
            localStorage.setItem("sidebarState", state);
        }

        document.addEventListener("fullscreenchange", function () {
            //console.log("Fullscreen Change...");
            const toggleButton = document.getElementById("toggle-sidebar");
            if (document.fullscreenElement) {
                setSidebarState("hidden");
                // toggleButton.style.maxHeight = "0px";
                // toggleButton.style.minHeight = "0px";
                // toggleButton.style.overflow = "clip"
                // toggleButton.style.pointerEvents = "none";
            } else {
                setSidebarState("hidden");
                // toggleButton.style.opacity = .5;
                // toggleButton.style.pointerEvents = "auto";
                // toggleButton.style.maxHeight = "revert";
                // toggleButton.style.minHeight = "revert";
                // toggleButton.style.overflow = "unset"
                setTimeout(() => {
                    //console.log("delayed fullscreen change trigger");
                    const viewer = document.getElementById("viewer");
                    determineSpread();
                    rendition.resize(viewer.clientWidth, (viewer.clientHeight));
                }, 100);
            }
        });

        // One the navigation is loaded, make TOC
        book.loaded.navigation.then(function (toc) {
            console.log("Making TOC...");
            var $select = document.getElementById("toc");
            var docfrag = document.createDocumentFragment();

            let selectHeader = document.createElement("option");
            selectHeader.textContent = "Table Of Contents";

            docfrag.appendChild(selectHeader);

            toc.forEach(function (chapter) {
                var option = document.createElement("option");
                option.textContent = chapter.label;
                option.setAttribute("ref", chapter.href);

                docfrag.appendChild(option);
            });

            $select.appendChild(docfrag);

            $select.onchange = function () {
                var index = $select.selectedIndex;
                var url = $select.options[index].getAttribute("ref");
                if (url) {
                    rendition.display(url);
                }
                return false;
            };

            var userAnnotations = document.getElementById('bookmarks');
            // Annotations
            Array.from(userAnnotations.options).forEach(function (annotation) {
                var cfi = annotation.value;

                if (cfi && cfi !== "Bookmarks") {
                    // Check if the option text starts with "H-"
                    if (annotation.textContent.trim().indexOf("H-") === 0) {
                        rendition.annotations.highlight(cfi, {}, function (e) {
                            //console.log("Re-highlighted", e.target);
                            showPopup(e.target.getBoundingClientRect().left, e.target.getBoundingClientRect().bottom, "clickedhighlight", cfi);
                        });
                    }
                }
            });
        });

        const currentTheme = localStorage.getItem('theme') ? localStorage.getItem('theme') : "Modern-Light";
        // Now that the view manager exists, these methods work:
        const custom_epub_default = document.getElementsByName('custom-epub-default')[0].content;
        if (custom_epub_default) {
            if (custom_epub_default === 'True') {
                //console.log("Custom epub default set, using custom theme.");
                if (currentTheme) {
                    rendition.themes.select(currentTheme.replace(' ', '-'));
                }
                document.getElementById("viewer").style.backgroundColor = "transparent";
            } else {
                //console.log("Custom epub default not set, using default theme.");
                rendition.themes.default({
                    "body": {
                        "background": "none",
                    },
                });
                document.getElementById("viewer").style.backgroundImage = "var(--background-split-page)";
            }
        }
        rendition.themes.fontSize("100%");

        try {
            update_last_read_position();
        } catch (error) {
            // ignore
        }

        const fullscreen = document.getElementById("fullscreen");
        // Attach event listener to the button
        if (fullscreen) {
            fullscreen.addEventListener("click", toggleFullscreen);
        }

        function toggleFullscreen() {
            if (document.fullscreenElement) {
                document.exitFullscreen();
            } else {
                document.documentElement.requestFullscreen();
            }
        }

        if (rendition != undefined) {
            rendition.hooks.content.register(function (contents) {
                // Adapted from example here: https://github.com/futurepress/epub.js/wiki/Tips-and-Tricks-%28v0.3%29
                const el = contents.document.documentElement;
                if (el) {
                    //Enable swipe gesture to flip a page
                    let start;
                    let end;

                    el.addEventListener('touchstart', (event) => {
                        start = event.changedTouches[0];
                        //console.log('Touch Event Start');
                    });

                    el.addEventListener('touchend', (event) => {
                        console.log("Audio? ", audio, ", playing? ", playing);
                        // If no audio element, or audio is not playing, disable swiping
                        if (!audio || !playing) {
                            //console.log('Touch Event End');
                            end = event.changedTouches[0];
                            const bound = el.getBoundingClientRect();
                            const hr = (end.screenX - start.screenX) / bound.width;
                            const vr = Math.abs((end.screenY - start.screenY) / bound.height);
                            //console.log(`hr: ${hr}/.005, vr: ${vr}/.03`);
                            if (hr > 0.005 && vr > .005) return rendition.prev();
                            if (hr < -0.005 && vr > .005) return rendition.next();
                        }
                    });
                }
            });
        }

        // When a bookmark is selected, jump to that location
        document.getElementById('bookmarks').addEventListener("change", function (e) {
            var selectEl = e.target;
            var selectedOption = selectEl.options[selectEl.selectedIndex];
            var cfi = selectedOption.value;
            if (cfi && cfi !== "Bookmarks") {
                rendition.display(cfi).then(function () {
                    console.log(selectedOption.textContent);
                });
            }
        });

        window.addEventListener("resize", () => {
            //console.log("Window Resizing...");
            const viewer = document.getElementById("viewer");

            determineSpread();
            // const w = window.visualViewport?.width  ?? window.innerWidth;
            const w = viewer.clientWidth;
            const h = Math.min(viewer.clientHeight, ((window.visualViewport?.height ?? window.innerHeight)));//- parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.75));
            //console.log(w, " x ", h);
            rendition.resize(w, h);
        });

        if (rendition && !cuesProcessed) {
            const loadingOverlay = document.getElementById("loading-overlay");
            const trackElement = document.getElementById('textTrack');
            console.log("Rendition loaded, awaiting audio/vtt");
            // Check if the track is already loaded
            if (trackElement && trackElement.readyState === 2) { // 2 = LOADED
                console.log("Track Already Loaded!");
                processCues(trackElement.track, rendition);
                loadingOverlay.style.display = 'none';
            } else if (trackElement && trackElement.readyState === 3) {
                loadingOverlay.style.display = 'none';
                console.log("VTT failed to load...");
            } else if (trackElement) {
                console.log("Awaiting VTT load event...");
                // Listen for the 'load' event on the track element
                trackElement.addEventListener('load', () => {
                    console.log("waiting for the track...");
                    processCues(trackElement.track, rendition);
                    loadingOverlay.style.display = 'none';
                });
            }
        } else {
            console.warn("Annotations module not available yet.");
        }
    }).then(() => {
        setTimeout(() => {
            const viewer = document.getElementById("viewer");
            determineSpread();
            rendition.resize(viewer.clientWidth, (viewer.clientHeight));
        }, 1000);
    });

} else {
    var poster = document.getElementById("player-bar-poster");
    if (poster) {
        poster.style.transform = "translate(0,0)";
    }
}

const audio = document.getElementById("audio-player");
var track = undefined;
if (audio) {

    // -- MEDIA SESSION API CONFIG ---
    if ('mediaSession' in navigator) {
        let title = document.querySelector('title').textContent;
        const author = document.getElementsByName('author')[0].content;
        let imgsrc = document.getElementById("player-bar-poster").src;
        // 1. Set metadata so lock‐screen/notification UI shows title, artist, artwork.
        navigator.mediaSession.metadata = new MediaMetadata({
            title: title ? title : "",
            artist: author,
            // album: 'Greatest Hits',
            artwork: [
                { src: imgsrc, sizes: '107x160', type: 'image/png' },
                // We should get higher resolution options for this, also something wide, and/or square in addition to poster shaped
            ]
        });

        // 2. Wire up action handlers for play/pause/seek/etc.
        navigator.mediaSession.setActionHandler('play', () => {
            audio.play();
            navigator.mediaSession.playbackState = "playing";
        });
        navigator.mediaSession.setActionHandler('pause', () => {
            audio.pause();
            navigator.mediaSession.playbackState = "paused";
        });
        navigator.mediaSession.setActionHandler('stop', () => {
            audio.pause();
            audio.currentTime = 0;
            // navigator.mediaSession.playbackState = "none";
        });
        navigator.mediaSession.setActionHandler('seekbackward', details => {
            rewind();
        });
        navigator.mediaSession.setActionHandler('seekforward', details => {
            fastforward();
        });
        navigator.mediaSession.setActionHandler('seekto', details => {
            if (details.fastSeek && 'fastSeek' in audio) {
                audio.fastSeek(details.seekTime);
            } else {
                audio.currentTime = details.seekTime;
            }
        });

        function updateState() {
            navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
        }
        audio.addEventListener('play', updateState);
        audio.addEventListener('pause', updateState);
    }
    // -- END MEDIA SESSION API CONFIG ---

    // ---Audio Playback---

    // const trackElement = document.getElementById('textTrack');
    const audioSrcUrl = document.getElementsByName('audio-src-url')[0].content;
    console.log("Loading audio from:", audioSrcUrl,);//"with cache key:", audioSrcUrl);
    // const audioBlob = await fetchBlobCacheFirst(audioSrcUrl, audioSrcUrl);
    // const audioUrl = URL.createObjectURL(audioBlob);
    // audio.src = audioUrl;
    audio.src = audioSrcUrl;

    if (bookFilepath && bookFilepath !== "None") {
        const loadingOverlay = document.getElementById("loading-overlay");
        loadingOverlay.style.display = 'block';

        const vttUrlPath = document.getElementsByName('vtt-src-url')[0].content;
        // const vttBlob = await fetchBlobCacheFirst(vttUrlPath, vttUrlPath);
        // const vttUrl = URL.createObjectURL(vttBlob);

        const trackElement = document.createElement('track');
        trackElement.id = 'textTrack';
        trackElement.kind = 'subtitles';
        trackElement.label = 'English';
        trackElement.srclang = 'en';
        trackElement.default = true;
        // trackElement.src = vttUrl;
        trackElement.src = vttUrlPath;

        // 3) Append it to the audio element
        audio.appendChild(trackElement);
        // This triggers loading the VTT file, hidden tells the audio element we won't be displaying the subs in the audio element.
        if (trackElement) {
            console.log("found text track element");
            trackElement.track.mode = "hidden";
            // trackElement.load();
        }
    }

    audio.load();
    audio.addEventListener('loadedmetadata', () => {
        console.log('Duration:', audio.duration);
    });

    audio.addEventListener('canplaythrough', () => {
        console.log('Enough buffered to play through without interruption');
        const loadingOverlay = document.getElementById("loading-overlay");
        loadingOverlay.style.display = 'none';
    });

    audio.addEventListener('error', (e) => {
        console.error('Audio failed to load', e);
        // show a user-friendly message / disable related features
    });
    audio.addEventListener('stalled', () => {
        console.warn('Network stalled; buffering...');
    });
    // audio.addEventListener('progress', () => {
    //     if (audio.readyState < HTMLMediaElement.HAVE_METADATA) return;
    //     if (!isFinite(audio.duration)) return;
    //     console.log("progress?");
    //     const bufferBar = document.getElementById('buffer-bar');
    //     const duration = audio.duration;
    //     console.log("curr: ", duration);
    //     if (duration > 0) {
    //         for (let i = 0; i < audio.buffered.length; i++) {
    //             if (audio.buffered.start(audio.buffered.length - 1 - i) < audio.currentTime) {
    //                 document.getElementById("buffer-bar").style.width = `${(audio.buffered.end(audio.buffered.length - 1 - i) * 100) / duration}%`;
    //                 console.log(`${(audio.buffered.end(audio.buffered.length - 1 - i) * 100) / duration}%`);
    //                 break;
    //             }
    //         }
    //     }
    // });

    audio.onloadedmetadata = function () {
        const play = document.getElementById("play");
        const pause = document.getElementById("pause");

        // ——— 1) Grab raw strings ———
        const audioLocationElem = document.getElementsByName('audio_location')[0];
        const audioLocationStr = audioLocationElem ? audioLocationElem.content : null;
        const bookIdElem = document.getElementsByName('book_id')[0];
        const bookId = bookIdElem ? bookIdElem.content : null;

        // ——— 2) Parse saved vs. server times ———
        const savedTimeStr = bookId ? localStorage.getItem(bookId) : null;
        const localTime = savedTimeStr !== null ? parseFloat(savedTimeStr) : NaN;
        const serverTime = audioLocationStr !== null ? parseFloat(audioLocationStr) : NaN;

        const hasLocal = Number.isFinite(localTime);
        const hasServer = Number.isFinite(serverTime);

        // ——— 3) Pick the “best” timestamp ———
        let resumeTimeStamp;
        if (hasLocal && hasServer) {
            if (localTime > serverTime) {
                console.log('✔️ Local ahead of server');
                resumeTimeStamp = localTime;
            } else if (serverTime > localTime) {
                console.log('✔️ Server ahead of local');
                resumeTimeStamp = serverTime;
                localStorage.setItem(bookId, serverTime);
            } else {
                console.log('✔️ Local & server in sync');
                resumeTimeStamp = serverTime;
            }
        } else if (hasLocal) {
            console.log('✔️ Only local available');
            resumeTimeStamp = localTime;
        } else if (hasServer) {
            console.log('✔️ Only server available');
            resumeTimeStamp = serverTime;
            localStorage.setItem(bookId, serverTime);
        } else {
            console.log('⚠️ No valid progress found, defaulting to 0');
            resumeTimeStamp = 0;
        }

        // ——— 4) Clamp into [0, duration] & apply ———
        resumeTimeStamp = Math.min(Math.max(resumeTimeStamp, 0), audio.duration);
        audio.currentTime = resumeTimeStamp;
        console.log('▶️ Resuming at', resumeTimeStamp, 'seconds');

        const audioUrl = document.getElementsByName('audio-src-url')[0].content;
        play.addEventListener('click', async (e) => {
            e.preventDefault();
            play.style.display = "none";
            pause.style.display = "block";
            playing = true;
            audio.play();
            try {
                await downloadAudio(audioUrl, 'audio/x-m4b');
            } catch (err) {
                console.error('Download aborted', err);
            }
            const next = document.getElementById("next");
            const prev = document.getElementById("prev");
            if (prev) {
                prev.style.opacity = 0.0;
                prev.style.pointerEvents = "none";
            }
            if (next) {
                next.style.opacity = 0.0;
                next.style.pointerEvents = "none";
            }
        }, false);

        pause.addEventListener("click", function (e) {
            e.preventDefault();
            audio.pause();
            pause.style.display = "none";
            play.style.display = "block";
            playing = false;
            if (sleepTimerRunning) {
                showToast("Ending Sleep Timer");
                //console.log("Ending Sleep Timer");
                clearPreviousTimer();
                sleepTimerRunning = false;
            }
            const next = document.getElementById("next");
            const prev = document.getElementById("prev");
            if (prev) {
                prev.style.opacity = .2;
                prev.style.pointerEvents = "visible";
            }
            if (next) {
                next.style.opacity = .2;
                next.style.pointerEvents = "visible";
            }
        }, false);

        // Fast Forward and Rewind functionality
        const rewindButton = document.getElementById("rewind");
        const fastForwardButton = document.getElementById("fastforward");

        function rewind() {
            // Move back 10 seconds, but not below 0.
            if (audio.readyState >= 1) {
                audio.currentTime = Math.max(0, audio.currentTime - 10);
            }
            else {
                audio.addEventListener('loadedmetadata', () => {
                    let newTime = audio.currentTime - 10;
                    newTime = Math.max(0, newTime);
                    audio.currentTime = newTime;
                }, { once: true });
            }
        }
        rewindButton.addEventListener("click", function (e) {
            e.preventDefault();
            rewind();
        });

        function fastforward() {
            // Move forward 30 seconds, but not past the audio duration.
            if (audio.readyState >= 1) {
                audio.currentTime = Math.min(audio.duration, audio.currentTime + 30);
            }
            else {
                audio.addEventListener('loadedmetadata', () => {
                    let newTime = audio.currentTime + 30;
                    newTime = Math.min(audio.duration, newTime);
                    audio.currentTime = newTime;
                }, { once: true });
            }
        }
        fastForwardButton.addEventListener("click", function (e) {
            e.preventDefault();
            fastforward();
        });

        const volumeControl = document.getElementById("volumeControl");
        const volumeValue = document.getElementById("volumeValue");
        volumeControl.addEventListener("input", function () {
            audio.volume = parseFloat(volumeControl.value / 100);
            volumeValue.textContent = volumeControl.value + '%';
        });

        const speedControl = document.getElementById("speedControl");
        const speedValue = document.getElementById("speedValue");
        speedControl.addEventListener("input", function () {
            audio.playbackRate = parseFloat(speedControl.value);
            speedValue.textContent = speedControl.value + 'x';
        });

        const moreMenuControls = document.getElementById('more-menu-controls');
        const moreMenuBtn = document.getElementById("more-menu");
        const collapseAudio = document.getElementById("collapse");
        const expandAudio = document.getElementById("expand");
        const progressContainer = document.getElementById('progress-container');
        const progressBackgroundWrapper = document.getElementById("progress-background-wrapper");
        const barDropShadow = document.getElementById('bar-drop-shadow');
        const poster = document.getElementById("player-bar-poster");
        const playerCenter = document.getElementById("player-center");

        function collapse() {
            barDropShadow.style.backdropFilter = "blur(0px)";
            barDropShadow.style.backgroundColor = "transparent";
            moreMenuControls.style.display = "none";
            progressBackgroundWrapper.style.display = "none";
            collapseAudio.style.display = "none";
            playerCenter.style.display = "none";
            moreMenuBtn.style.display = "none";
            expandAudio.style.display = "block";
            barDropShadow.style.boxShadow = "unset";
            poster.style.display = "none";
        }

        function expand() {
            expandAudio.style.display = "none";
            collapseAudio.style.display = "block";
            progressBackgroundWrapper.style.display = "flex";
            playerCenter.style.display = "flex";
            moreMenuBtn.style.display = "block";
            poster.style.display = "block";
            barDropShadow.style.backgroundColor = "rgba(var(--background-color), 0.1)";
            barDropShadow.style.backdropFilter = "blur(5px)";
            barDropShadow.style.boxShadow = "var(--custom-drop-shadow)";
        }

        collapseAudio.addEventListener("click", collapse);

        expandAudio.addEventListener("click", expand);


        // Sleep Timer

        const sleepTimerInput = document.getElementById('sleep-timer-duration');
        const timerValue = document.getElementById('timer-value');

        let timer;
        let fadeInterval;

        sleepTimerInput.addEventListener('input', () => {
            timerValue.textContent = sleepTimerInput.value + " min";
        });

        var sleepTimerRunning = false;

        // ????
        sleepTimerInput.addEventListener('click', () => {
            sleepTimerRunning = true;
            if (playing) {
                const minutes = parseInt(sleepTimerInput.value, 10);
                const milliseconds = minutes * 60 * 1000;

                clearPreviousTimer();

                showToast(`Sleep timer started for ${minutes} minutes.`);
                console.log("starting timer");

                timer = setTimeout(() => {
                    console.log("Timer is up, fading...");
                    sleepTimerRunning = false;
                    fadeOutAudio();
                }, milliseconds);
            }
            else {
                showToast("Resume Playback to Start Timer");
                //console.log("Resume Playback to Start Timer");
            }
        });

        function clearPreviousTimer() {
            clearInterval(timer);
            clearInterval(fadeInterval);
        }

        function fadeOutAudio() {
            const fadeDuration = 5000; // Fade out over 5 seconds
            const fadeSteps = 50; // Number of steps in the fade-out
            const fadeStepTime = fadeDuration / fadeSteps;
            const initialVolume = audio.volume;
            const volumeStep = initialVolume / fadeSteps;

            fadeInterval = setInterval(() => {
                if (audio.volume > 0) {
                    audio.volume = Math.max(0, audio.volume - volumeStep);
                } else {
                    // Stop playback and clear fade interval when volume reaches 0
                    audio.pause();
                    clearInterval(fadeInterval);
                    audio.volume = initialVolume; // Reset volume for future
                }
            }, fadeStepTime);
        }

        let moreMenu = document.getElementById('more-menu');

        moreMenu.addEventListener('click', function () {
            if (moreMenuControls.style.display === "none" || moreMenuControls.style.display !== "flex") {
                moreMenuControls.style.display = "flex";
            } else {
                moreMenuControls.style.display = "none";
            }
        });

        // Progress bar elements
        const progressBar = document.getElementById('progress-bar');
        const currentTimeDisplay = document.getElementById('current-time');
        const durationDisplay = document.getElementById('duration');

        // Initialize time display when metadata is loaded
        if (audio.readyState > 0) {
            durationDisplay.textContent = formatTime(audio.duration);
            currentTimeDisplay.textContent = formatTime(audio.currentTime);
        } else {
            // Listen for the 'load' event on the track element
            //console.log("Audio Load Event")
            audio.addEventListener('load', () => {
                durationDisplay.textContent = formatTime(audio.duration);
                currentTimeDisplay.textContent = formatTime(audio.currentTime);
            });
        }

        // Update time display and progress bar
        audio.addEventListener('timeupdate', updateProgress);
        audio.addEventListener('loadedmetadata', () => {
            durationDisplay.textContent = formatTime(audio.duration);
        });

        // Handle progress bar clicks
        progressContainer.addEventListener('mousedown', (e) => {
            console.log("progress CONTAINER click");
            updateAudioProgressAndBar(e);
        });


        progressBar.onmousedown = function (event) {
            console.log("progress bar end tab clicked");
            event.preventDefault(); // prevent selection start (browser action)

            let currentEdge = progressBar.getBoundingClientRect().right;
            console.log("Right Edge at click: ", currentEdge);
            console.log("CLicked event x: ", event.clientX);

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);

            function onMouseMove(e) {
                console.log("progressbar drag, x:", e.clientX);
                // Why does caliling te updateAudioProgressAndBar not give us smooth scrubbing but pasting it here does??
                let delta = e.clientX - currentEdge;
                const rect = progressContainer.getBoundingClientRect();
                const clickX = e.clientX - rect.left; // X position of the click relative to the progress bar
                const progressBarWidth = rect.width; // Total width of the progress bar
                //console.log("seeking to: " + formatTime(clickX / progressBarWidth * audio.duration) + ", " + (clickX / progressBarWidth) * 100 + "%");
                const seekTime = clickX / progressBarWidth * audio.duration; // Calculate the seek time

                //console.log(formatTime(audio.currentTime))
                // Ensure the seek time is within valid bounds
                audio.currentTime = seekTime;//Math.max(0, Math.min(seekTime, audio.duration));
                //console.log(formatTime(audio.currentTime))
            }

            function onMouseUp() {
                document.removeEventListener('mouseup', onMouseUp);
                document.removeEventListener('mousemove', onMouseMove);
            }

        };

        progressBar.ondragstart = function () {
            return false;
        };

        let previousLocations = [];
        function navUndo() {
            if (previousLocations && previousLocations.length !== 0) {
                audio.currentTime = previousLocations.pop();
                updateProgress();
            }
        }
        document.getElementById("undo-nav").addEventListener('click', navUndo);
        function updateAudioProgressAndBar(e) {
            const rect = progressContainer.getBoundingClientRect();
            const clickX = e.clientX - rect.left; // X position of the click relative to the progress bar
            const progressBarWidth = rect.width; // Total width of the progress bar
            //console.log("seeking to: " + formatTime(clickX / progressBarWidth * audio.duration) + ", " + (clickX / progressBarWidth) * 100 + "%");
            const currentTime = audio.currentTime;
            previousLocations.push(currentTime);
            const seekTime = clickX / progressBarWidth * audio.duration; // Calculate the seek time

            //console.log(formatTime(audio.currentTime))
            // Ensure the seek time is within valid bounds
            audio.currentTime = seekTime;//Math.max(0, Math.min(seekTime, audio.duration));
            //console.log(formatTime(audio.currentTime))
        }

        // Update progress bar and time displays
        function updateProgress() {
            const progress = (audio.currentTime / audio.duration) * 100;
            progressBar.style.width = `${progress}%`;
            currentTimeDisplay.textContent = formatTime(audio.currentTime);
        }

    }
}

function processCues(track, rendition) {
    if (track && rendition) {
        //console.log('vtt track Ready');
        var cues = track.cues;
        //console.log("Number of Cues: ", cues.length);

        var old_word_highlights = [];
        track.addEventListener('cuechange', () => {

            //console.log('New Cue: ');
            old_word_highlights.forEach(h_range => {
                // Remove prev highlighted CFIs
                //console.log("Removing: ", cfiRange);
                try {
                    rendition.annotations.remove(h_range, "highlight");
                    rendition.annotations.remove(h_range, "underline");
                } catch (error) {
                    pass;
                }
            });
            // To account for rapid DOM updating keep a log of the last several and ensure they have been removed
            if (old_word_highlights.length > 10) {
                old_word_highlights = [];
            }
            const activeCue = track.activeCues[0];
            if (activeCue) {
                //let cur_cfi_prefix = (rendition.currentLocation().start.cfi).split('!')[0];
                //console.log("Prefix: ", cur_cfi_prefix);
                //const h_range = cur_cfi_prefix + "!" + activeCue.text + ")";
                const h_range = activeCue.text;
                var EpubCFI = new ePub.CFI();

                // If current EOP is before the currently highlighted/playing range, then display the new range
                if (EpubCFI.compare(currentEOP, h_range) !== 1) {
                    rendition.display(h_range);
                }
                // If the currently highlighted/playing range is before the beggining of the current page, then display the new range
                if (EpubCFI.compare(h_range, currentBOP) !== 1) {
                    rendition.display(h_range);
                }

                if (h_range) {
                    //console.log(document.getElementById("highlight-synced").checked);
                    if (rendition && document.getElementById("highlight-synced").checked) {
                        try {
                            rendition.annotations.highlight(h_range, {}, (e) => { /*  */ });
                        } catch (error) {
                            console.error("Error highlighting range:", error);
                        }
                    }
                    if (rendition && document.getElementById("underline-synced").checked) {
                        try {
                            rendition.annotations.underline(h_range, {}, (e) => { /*  */ });
                        } catch (error) {
                            console.error("Error underlining range:", error);
                        }
                    }
                    old_word_highlights.push(h_range);
                }
            }
        });
    }
    console.log('Done Proccessing Cues...');
    cuesProcessed = true;
}

function CfiFromTimestamp(textTrack, currentTime) {
    const cues = textTrack.cues;
    if (!cues || cues.length === 0) return null;

    let left = 0;
    let right = cues.length - 1;

    // Binary search to find the first cue with startTime > currentTime
    while (left <= right) {
        const mid = Math.floor((left + right) / 2);
        if (cues[mid].startTime <= currentTime) {
            left = mid + 1;
        } else {
            right = mid - 1;
        }
    }
    //console.log(left < cues.length ? cues[left].text : null);
    // left now points to the next cue or cues.length if none exists
    return left < cues.length ? cues[left].text : null;
}

function updateAudioTimestampFromTextLocation(epubLoc, mapping) {
    let EpubCFI = new ePub.CFI();
    const keys = Object.keys(mapping);

    // Binary search for the first CFI that comes after the current text location.
    let left = 0;
    let right = keys.length - 1;
    while (left <= right) {
        const mid = Math.floor((left + right) / 2);
        if (EpubCFI.compare(keys[mid], epubLoc) <= 0) {
            left = mid + 1;
        } else {
            right = mid - 1;
        }
    }

    // 'left' points to the next CFI or is at the end.
    const selectedKey = left < keys.length ? keys[left] : keys[keys.length - 1];
    const newTimestamp = mapping[selectedKey];

    // Update the audio element's currentTime.
    //console.log(`Updated audio time to ${newTimestamp} seconds, based on text location ${selectedKey}`);
    return newTimestamp;
}

async function fetchAudioMapping(filename) {
    const url = `/books/${filename}`;
    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const mapping = await response.json();
        return mapping;
    } catch (error) {
        console.error("Error fetching audio mapping:", error);
        return null;
    }
}

function getCSRFToken() {
    let cookieValue = null;
    if (document.cookie && document.cookie !== '') {
        const cookies = document.cookie.split(';');
        for (let i = 0; i < cookies.length; i++) {
            const cookie = cookies[i].trim();
            // Does this cookie string begin with the name we want?
            if (cookie.substring(0, "csrftoken".length + 1) === ("csrftoken" + '=')) {
                cookieValue = decodeURIComponent(cookie.substring("csrftoken".length + 1));
                break;
            }
        }
    }
    return cookieValue;
}

function formatTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secondsRemaining = Math.floor(seconds % 60);

    // Format to always show two digits for minutes and seconds
    const formattedMinutes = minutes < 10 ? '0' + minutes : minutes;
    const formattedSeconds = secondsRemaining < 10 ? '0' + secondsRemaining : secondsRemaining;

    return `${hours}:${formattedMinutes}:${formattedSeconds}`;
}

// Function to save the current audio time to localStorage
function saveAudioProgress() {
    if (audio) {
        const currentTime = audio.currentTime;
        const bookId = document.getElementsByName('book_id')[0].content;
        localStorage.setItem(bookId, currentTime);
        //console.log(`Saved progress for ${bookId}: ${currentTime}`);
    }
}

// Save progress every 5 seconds
setInterval(saveAudioProgress, 5000);
