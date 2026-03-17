import { adjustPopupPlacement, setSidebarState, getDeviceType, closeModal, hideHeader, showHeader } from './utils.js';
const TOTAL_PAGES = document.getElementById('pagecount').content;
const pages = new Map();           // Map<index, string|Promise<string>>
const controllers = new Map();     // Map<index, AbortController>
const CHUNK_SIZE = 10;

const leftPage = document.getElementsByClassName('left-page')[0];
const rightPage = document.getElementsByClassName('right-page')[0];

let pagesDisplayed = 2;
let pageIndex = 0;

document.addEventListener("DOMContentLoaded", function () {
    const bookId = document.getElementById('book_id').content;

    if (document.getElementById('comic_location').content) {
        // console.log("Prior location found: ", parseInt(document.getElementById('comic_location').content));
        pageIndex = parseInt(document.getElementById('comic_location').content);
    }
    // console.log("Initial Page Index: ", pageIndex);

    fetchPages();
    const loadingOverlay = document.getElementById("loading-overlay");
    loadingOverlay.style.display = 'none';

    leftPage.addEventListener('contextmenu', e => e.preventDefault());
    rightPage.addEventListener('contextmenu', e => e.preventDefault());

    const singlePageOverride = document.getElementById('single-page');
    singlePageOverride.addEventListener('change', determineSpread);

    // -----v Navigation v------
    const next = document.getElementById("next");
    const prev = document.getElementById("prev");
    next.addEventListener("click", nextPage);
    prev.addEventListener("click", prevPage);

    var keyListener = function (e) {
        // Left Key
        if ((e.keyCode || e.which) == 37) {
            prevPage();
        }
        // Right Key
        if ((e.keyCode || e.which) == 39) {
            nextPage();
        }
    };
    document.addEventListener("keyup", keyListener, false);

    //----- Swiping and long press -----
    const el = document.documentElement;
    if (el) {
        //Enable swipe gesture to flip a page
        const HORIZONTAL_FRACTION = 0.025;   // ≥ 2.5 % of element width counts as a swipe
        const MAX_OFF_AXIS_FRACTION = 0.07; // ≤ 3 % of element height (rejects diagonal)
        let start;
        let end;

        el.addEventListener('touchstart', (event) => {
            start = event.changedTouches[0];
            //console.log('Touch Event Start');
        });
        el.addEventListener('touchend', (event) => {
            //console.log('Touch Event End');
            end = event.changedTouches[0];
            const bound = el.getBoundingClientRect();
            const hr = (end.screenX - start.screenX) / bound.width;
            const vr = Math.abs((end.screenY - start.screenY) / bound.height);
            // console.log(`hr: ${hr}, vr: ${vr}`);
            // a horizontal delta larger than .025 with less than .07 vertical delta
            if (hr > HORIZONTAL_FRACTION && vr < MAX_OFF_AXIS_FRACTION) return prevPage();
            if (hr < -HORIZONTAL_FRACTION && vr < MAX_OFF_AXIS_FRACTION) return nextPage();
        });


        // ——————————————————————————————————————————————————————————————
        // long‑press helper
        // ——————————————————————————————————————————————————————————————
        function makePointerHelpers() {
            function addTapListener(el, cb, { moveTol = 10, delay = 300 } = {}) {
                let startX, startY, startT;
                const down = e => {
                    startX = e.clientX; startY = e.clientY; startT = e.timeStamp;
                };
                const up = e => {
                    const dt = e.timeStamp - startT;
                    const dx = Math.abs(e.clientX - startX);
                    const dy = Math.abs(e.clientY - startY);
                    if (dt <= delay && dx <= moveTol && dy <= moveTol) cb(e);
                };
                el.addEventListener('pointerdown', down, { passive: true });
                el.addEventListener('pointerup', up, { passive: true });
                return () => {
                    el.removeEventListener('pointerdown', down);
                    el.removeEventListener('pointerup', up);
                };
            }

            function addLongPressListener(el, cb, { moveTol = 10, delay = 500 } = {}) {
                let timer, startX, startY;
                const down = e => {
                    startX = e.clientX; startY = e.clientY;
                    timer = setTimeout(function () {
                        e.preventDefault();
                        cb(e);
                    }, delay)
                    // timer = setTimeout(() => cb(e), delay);
                };
                const move = e => {
                    if (!timer) return;
                    if (Math.abs(e.clientX - startX) > moveTol ||
                        Math.abs(e.clientY - startY) > moveTol) {
                        clearTimeout(timer); timer = null;
                    }
                };
                const cancel = () => { clearTimeout(timer); timer = null; };
                el.addEventListener('pointerdown', down, { passive: true });
                el.addEventListener('pointermove', move, { passive: true });
                el.addEventListener('pointerup', cancel, { passive: true });
                el.addEventListener('pointercancel', cancel, { passive: true });
                return () => {
                    el.removeEventListener('pointerdown', down);
                    el.removeEventListener('pointermove', move);
                    el.removeEventListener('pointerup', cancel);
                    el.removeEventListener('pointercancel', cancel);
                };
            }

            return { addTapListener, addLongPressListener };
        }

        const { addTapListener, addLongPressListener } = makePointerHelpers();
        const viewer = document.getElementById("viewer");
        // addTapListener(viewer, e => console.log('tap', e.target));
        addTapListener(viewer, e => headerToggle());
        if (viewer) {
            addLongPressListener(viewer, event => {
                // figure out coords
                let x, y;
                if (event.changedTouches && event.changedTouches.length) {
                    const t = event.changedTouches[0];
                    x = t.clientX;
                    y = t.clientY;
                } else {
                    x = event.clientX;
                    y = event.clientY;
                }

                // Determine which page image was under the event
                const img = event.target.closest('img');
                if (!img || !viewer.contains(img)) return;  // clicked outside an image
                console.log('you clicked image:', img.src);
                // show your popup!
                showPopup(x, y, img, pageIndex);
            }, 150);
        }
    }
    // -----^ Navigation ^------

    window.addEventListener("resize", determineSpread);

    const custom_epub_default = document.getElementById('custom-epub-default').content;
    if (custom_epub_default) {
        if (custom_epub_default === 'True') {
            document.getElementById("viewer").style.backgroundColor = "transparent";
        } else {
            //console.log("Custom epub default not set, using default theme.");
            document.getElementById("viewer").style.backgroundImage = "var(--background-split-page)";
        }
    }

    const fullscreen = document.getElementById("fullscreen");
    // Attach event listener to the button
    if (fullscreen) {
        fullscreen.addEventListener("click", toggleFullscreen);
    }
    document.addEventListener("fullscreenchange", function () {
        //console.log("Fullscreen Change...");
        if (document.fullscreenElement) {
            setSidebarState("hidden");

        } else {
            setSidebarState("hidden");
            setTimeout(() => {
                //console.log("delayed fullscreen change trigger");
                determineSpread();
            }, 100);
        }
    });

    // Attach to Done/Save button
    document.getElementById("donewsettings").addEventListener('click', async () => {
        closeModal();
        const payload = { force_single_page_comic: document.getElementById('single-page').checked };
        const csrfToken = document.querySelector('[name=csrfmiddlewaretoken]').value;
        console.log("BOOOK: ", bookId)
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

    const settingsOverlay = document.getElementById("settings-overlay")
    settingsOverlay.addEventListener('click', closeModal);

    const settingsBtn = document.getElementById("ebook-settings-btn");
    settingsBtn.addEventListener("click", showModal);

    function showModal() {
        const modal = document.getElementById("modal");
        settingsOverlay.style.display = 'block';
        modal.style.display = 'flex';
    }

    // -----v Table of Contents Generation v------
    const toc = document.getElementById("toc");
    toc.selectedIndex = 0;
    let docfrag = document.createDocumentFragment();

    let selectHeader = document.createElement("option");
    selectHeader.textContent = "Table Of Contents";

    docfrag.appendChild(selectHeader);

    for (let i = 0; i < TOTAL_PAGES; i++) {
        var option = document.createElement("option");
        option.textContent = `Page - ${i}`;
        option.setAttribute("ref", i);
        docfrag.appendChild(option);
    }
    toc.appendChild(docfrag);

    toc.onchange = function () {
        let index = toc.selectedIndex;
        let page = toc.options[index].getAttribute("ref");
        if (page) {
            // console.log(parseInt(page));
            pageIndex = parseInt(page);
            updatePages();
        }
    };
    // -----^ Table of Contents Generation ^------

    const bookmarkButton = document.getElementById("bookmark-page");
    bookmarkButton.addEventListener("click", function () {
        const isBookmarked = document.getElementById('is-bookmarked');
        if (isBookmarked.style.display !== "block") {
            // Bookmarked
            pageIsBookmarked();
            bookmark(pageIndex)
        } else {// Not Bookmarked
            console.log("unbookmarking!")
            pageIsNotBookmarked();
            removeBookmarksOnPage();
        }
    });

    const bookmarksModalButton = document.getElementById("bookmarks-button");
    const bookmarksModal = document.getElementById("bookmarks-modal");
    bookmarksModalButton.addEventListener("click", function (e) {
        bookmarksModal.style.display = "flex";
        settingsOverlay.style.display = 'block';
    });

    let bookmarksAndHighlights = document.querySelectorAll('.bookmarkOrHighlightLink');
    for (const link of bookmarksAndHighlights) {
        link.addEventListener("click", handleLinkClick);
    }

    let annotationsRemoveButtons = document.querySelectorAll('.bookmarks-toggle');
    for (const span of annotationsRemoveButtons) {
        span.addEventListener("click", () => {
            removeThisAnnotation(span)
        });
    }

    let editAnnotationButtons = document.querySelectorAll('.pencil');
    for (const span of editAnnotationButtons) {
        span.addEventListener("click", () => {
            editThisAnnotation(span);
        });
    }

    let doneEditingAnnotations = document.querySelectorAll('.done-editing');
    for (const button of doneEditingAnnotations) {
        button.addEventListener("click", () => { 
            doneEditingAnnotation(button);
        });
    }

    determineSpread();
    checkIfPageIsBookmark();

    // loop to update user progress every 30 seconds in the database
    const updateInterval = 30000
    // 3 seconds
    // const updateInterval = 3000

    setTimeout(function () {
        // console.log("firing intervals after 30 seconds...");
        // setInterval(calculateTimeRemaining, updateInterval)
        setInterval(update_last_read_position, updateInterval)
    }, updateInterval)

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            // calculateTimeRemaining()
            update_last_read_position();
        }
    });

    // Fallback handler – in case visibilitychange isn’t supported or doesn’t fire
    window.addEventListener("pagehide", () => {
        // calculateTimeRemaining()
        update_last_read_position();
    });
});

function fetchPage(i) {
    if (pages.has(i)) {
        const entry = pages.get(i);
        return (entry instanceof Promise) ? entry : Promise.resolve(entry);
    }
    const controller = new AbortController();
    controllers.set(i, controller);

    const p = fetch(PAGE_URLS[i], { signal: controller.signal })
        .then(r => {
            if (!r.ok) throw new Error(`Fetch failed for page ${i}`);
            return r.blob();
        })
        .then(blob => {
            const url = URL.createObjectURL(blob);
            pages.set(i, url);
            controllers.delete(i);
            return url;
        })
        .catch(err => {
            controllers.delete(i);
            pages.delete(i);
            if (err.name !== 'AbortError') throw err;
        });

    pages.set(i, p);
    return p;
}

function atStart() {
    return (pageIndex === 0);
}

function atEnd() {
    if (pagesDisplayed === 2) {
        return (pageIndex === TOTAL_PAGES - 2);
    } else {
        return (pageIndex === TOTAL_PAGES - 1);
    }

}

function checkComicBounderies() {
    const next = document.getElementById("next");
    const prev = document.getElementById("prev");
    if (atEnd()) {
        next.style.visibility = "hidden";
    } else {
        next.style.visibility = "visible";
    }

    if (atStart()) {
        prev.style.visibility = "hidden";
    } else {
        prev.style.visibility = "visible";
    }
}

function determineSpread() {
    const viewer = document.getElementById("viewer");
    const divider = document.getElementById("divider");
    const leftPage = document.getElementsByClassName('left-page')[0];
    const rightPage = document.getElementsByClassName('right-page')[0];
    const singlePageOverride = document.getElementById('single-page');
    if (window.innerWidth > window.innerHeight && !singlePageOverride.checked) {
        //console.log("Landscape!");
        pagesDisplayed = 2;
        leftPage.style.display = 'block';
        leftPage.classList.remove('single');
        rightPage.style.display = 'block';
        divider.style.display = "block";
        viewer.style.backgroundImage = "var(--background-split-page)";
    } else {
        //console.log("Portrait!");
        pagesDisplayed = 1;
        leftPage.style.display = 'block';
        leftPage.classList.add('single');
        rightPage.style.display = 'none';
        divider.style.display = "none";
        viewer.style.backgroundImage = "none";
    }
    checkComicBounderies();
}

function headerToggle() {
    const header = document.querySelector("header");
    // const timeRemaining = document.getElementById("time_remaining");
    if (document.getElementById("navigation").style.display === "flex") {
        hideHeader();
    } else {
        showHeader();
    }
    hidePopup();
}

// —————v popup helpers v—————
function hidePopup() {
    const popup = document.getElementById('textPopup');
    popup.style.display = 'none';
}

async function copyImageToClipboard(img) {
    const canvas_img = new Image
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')

    function setCanvasImage(path, func) {
        canvas_img.onload = function () {
            c.width = this.naturalWidth
            c.height = this.naturalHeight
            ctx.drawImage(this, 0, 0)
            c.toBlob(blob => {
                func(blob)
            }, 'image/png')
        }
        canvas_img.src = path
    }

    setCanvasImage(img.src, (imgBlob) => {
        console.log('doing it!')
        navigator.clipboard.write(
            [
                new ClipboardItem({ 'image/png': imgBlob })
            ]
        )
            .then(e => { console.log('Image copied to clipboard') })
            .catch(e => { console.log(e) })
    })
    hidePopup();
    // showToast(`Page image copied to clipboard`);
    hideHeader();
};

function showPopup(x, y, selection, locationAnchor) {
    // Display the popup at the given coordinates grab image/text selection, and update buttons based on CFIRange or pageIndex .
    //console.log(selection, " : ", locationAnchor);
    updateComicButtons(selection, locationAnchor);
    // Subtract 85px to place *above* word, not bellow
    adjustPopupPlacement(x, y - 85);
}
// —————^ popup helpers ^—————

function removeBookmarksOnPage(page) {
    const bookmarkList = document.getElementById('bookmarks');
    let bkmrkToDelete = `B- Page: ${page}`
    Array.from(document.getElementById('bookmarks').options).every(option => {
        // console.log(`Is ${page} Bookmarked? ${option.text.trim() === bkmrkToDelete.trim()}`)
        if (option.text.trim() === bkmrkToDelete.trim()) {
            removeTitleLocation('bookmark', page);
            bookmarkList.remove(option);
            return false;
        }
        return true;
    });
    return;
}

function toggleSinglePageOverride() {
    const singlePageOverride = document.getElementById('single-page');
    if (singlePageOverride.checked == true) {
        singlePageOverride.checked = false;
    } else {
        singlePageOverride.checked = true;
    }
    determineSpread();
    hidePopup();
    hideHeader();
}

// Update the button actions based on the current selected text.
export function updateComicButtons(img, page) {
    const toggleSinglePage = document.getElementById('toggleSinglePage');
    const copyBtn = document.getElementById('copyBtn');

    toggleSinglePage.onclick = () => toggleSinglePageOverride();
    copyBtn.onclick = () => copyImageToClipboard(img);
}

function toggleFullscreen() {
    if (document.fullscreenElement) {
        document.exitFullscreen();
    } else {
        document.documentElement.requestFullscreen();
    }
}

function bookmark(page) {
    let displayText = `B- Page: ${page}`;
    let annotation = document.createElement('li');
    annotation.classList.add('annotation-item');

    let annotationLink = document.createElement('a');
    annotationLink.textContent = displayText;
    annotationLink.dataset.page = page;
    annotationLink.classList.add('bookmarkOrHighlightLink');
    annotationLink.href = "#"

    annotationLink.addEventListener("click", function (e) {
        handleLinkClick(e);
    });
    annotation.append(annotationLink);

    const iconTemplate = document.getElementById('bookmark-icon-template');
    // Clone the SVG element from the template's content
    const iconClone = iconTemplate.content.cloneNode(true);
    // Prepend the cloned SVG to the target list item
    annotation.prepend(iconClone);

    // Append the option to the bookmarks list
    document.getElementById('annotations-list').appendChild(annotation);
    saveTitleLocation('bookmark', `${page}`, displayText);
    hidePopup();
}

// Helper function to send bookmark/highlight data to the backend (TitleLocation model)
function saveTitleLocation(bookmark_type, page, displayText) {
    console.log("Saving Location...");
    var data = new FormData();
    data.append('csrfmiddlewaretoken', getCSRFToken());
    data.append('comic_location', page);
    data.append('audio_location', page);
    data.append('text_location', page);
    data.append('location_text_snippet', displayText)
    data.append('bookmark_type', bookmark_type);
    data.append('progress_percentage', (pageIndex / TOTAL_PAGES));
    const bookId = document.getElementById('book_id').content;
    navigator.sendBeacon(`/bookmarks/${bookId}/`, data);
}

function removeThisAnnotation(span) {
    console.log("Removing the specified annotation!!");
    
    const li = span.parentElement;
    const link = li.querySelector('.bookmarkOrHighlightLink');
    // console.log("Removing specified link!", link.textContent);
    if (link.textContent.trim().startsWith("B-")) {
        removeTitleLocation("bookmark", link.dataset.page);
    } else if (link.textContent.trim().startsWith("H-")) {
        removeTitleLocation("highlight", link.dataset.page);
    }
    li.remove();
}

function editThisAnnotation(span) {
    // console.log("Edit Clicked!");
    const li = span.parentElement;
    const link = li.querySelector('.bookmarkOrHighlightLink');
    if (link.textContent.trim().startsWith("B-")) {
        let prefix = document.createElement('meta');
        prefix.content = "B-";
        li.appendChild(prefix);
        link.textContent = link.textContent.replace("B-", "");
    } else if (link.textContent.trim().startsWith("H-")) {
        let prefix = document.createElement('meta');
        prefix.content = "H-";
        li.appendChild(prefix);
        link.textContent = link.textContent.replace("H-", "");
    }
    link.removeEventListener("click", handleLinkClick);
    link.contentEditable = true;
    link.focus();
    const doneEditing = li.querySelector('.done-editing');
    doneEditing.style.display = "flex";
}

function doneEditingAnnotation(button) {
    const li = button.parentElement;
    const link = li.querySelector('.bookmarkOrHighlightLink');
    link.contentEditable = false;
    let prefix = li.querySelector('meta')?.content;
    console.log("Prefix: ", prefix);

    link.textContent = prefix + " " + link.textContent;

    if (link.textContent.trim().startsWith("B-")) {
        removeTitleLocation("bookmark", link.dataset.cfi);
        saveTitleLocation("bookmark", link.dataset.cfi, link.textContent);
    } else if (link.textContent.trim().startsWith("H-")) {
        removeTitleLocation("highlight", link.dataset.cfi);
        saveTitleLocation("highlight", link.dataset.cfi, link.textContent);
    }
    link.addEventListener("click", handleLinkClick);
    const doneEditing = li.querySelector('.done-editing');
    doneEditing.style.display = "none";
}

function handleLinkClick(event) {
    const link = event.currentTarget;
    const page = link.dataset.page;
    if (page) {
        // console.log(parseInt(page));
        pageIndex = parseInt(page);
        updatePages();
    }
}

async function fetchPages(quantity = 10) {
    const start = Math.min(pageIndex + pages.size, TOTAL_PAGES);
    const end = Math.min(start + quantity, TOTAL_PAGES);
    for (let i = start; i < end; i++) {
        fetchPage(i);
    }
    // console.log(`Page Index: ${pageIndex}, Cached: ${pages.length}`);
}

function abortObsolete() {
    controllers.forEach((ctrl, i) => {
        if (i !== pageIndex && i !== pageIndex + 1) {
            ctrl.abort();
            controllers.delete(i);
            pages.delete(i);
        }
    });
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

async function updatePages() {
    abortObsolete();
    leftPage.style.display = "none";
    rightPage.style.display = "none";
    try {
        leftPage.src = await fetchPage(pageIndex);
    } catch {
        leftPage.src = '';
    }

    if (pageIndex + 1 < TOTAL_PAGES) {
        try {
            rightPage.src = await fetchPage(pageIndex + 1);
        } catch {
            rightPage.src = '';
        }
    } else {
        rightPage.src = '';
    }

    checkIfPageIsBookmark();
    leftPage.style.display = "block";
    rightPage.style.display = "block";
    // console.log(`Page Index: ${pageIndex}`);
    if (pages.size - pageIndex < CHUNK_SIZE / 2) {
        fetchPages();
    }
    determineSpread();
}

function checkIfPageIsBookmark() {
    let pageOption = `B- Page: ${pageIndex}`
    const listItems = document.getElementById('annotations-list').children;

    Array.from(listItems).forEach(function (li) {
        console.log(`Is ${pageIndex} Bookmarked? ${li.querySelector('a').text.trim() === pageOption.trim()}`)
        if (li.querySelector('a').text.trim() === pageOption.trim()) {
            pageIsBookmarked();
            return false;
        } else {
            pageIsNotBookmarked();
        }
        return true;
    });
}

function nextPage() {
    // console.log("From: ", pageIndex, "- To: ", Math.min(pageIndex + pagesDisplayed, TOTAL_PAGES - pagesDisplayed));
    pageIndex = Math.min(pageIndex + pagesDisplayed, TOTAL_PAGES - pagesDisplayed);
    updatePages();
}

function prevPage() {
    // console.log("From: ", pageIndex, "- To: ", Math.max(pageIndex - pagesDisplayed, 0));
    pageIndex = Math.max(pageIndex - pagesDisplayed, 0);
    updatePages();
}

function pageIsBookmarked() {
    const notBookmarked = document.getElementById("not-bookmarked");
    const isBookmarked = document.getElementById('is-bookmarked');
    // Bookmarked
    isBookmarked.style.display = "block";
    notBookmarked.style.display = "none";
}

function pageIsNotBookmarked() {
    const notBookmarked = document.getElementById("not-bookmarked");
    const isBookmarked = document.getElementById('is-bookmarked');
    // Bookmarked
    notBookmarked.style.display = "block";
    isBookmarked.style.display = "none";
}

function removeTitleLocation(bookmark_type = 'bookmark', page) {
    console.log("removing bkmrk from backend");
    const bookId = document.getElementById('book_id').content;
    let data = new FormData();
    data.append('csrfmiddlewaretoken', getCSRFToken());
    data.append('comic_location', page);
    data.append('bookmark_type', bookmark_type);
    navigator.sendBeacon(`/books/delete-bookmark/${bookId}/`, data);
}

async function update_last_read_position() {
    console.log("Updating last read position...");
    // saveTitleLocation('last_read_position', pageIndex, `Last Read Pg: ${pageIndex}`);
    const last_read_data = new FormData();
    last_read_data.append('text_location', "");
    last_read_data.append('audio_location', 0);
    last_read_data.append('comic_location', pageIndex);
    last_read_data.append('csrfmiddlewaretoken', getCSRFToken());
    last_read_data.append('progress_percentage', ((pageIndex / TOTAL_PAGES) * 100));
    last_read_data.append('time_remaining', isFinite(document.getElementById("time_remaining").content) ? document.getElementById("time_remaining").content : -1)
    last_read_data.append('last_read_at', new Date().toISOString());
    try {
        //send http request to update database
        const bookId = document.getElementById('book_id').content;
        // console.log("book id: ", bookId)
        navigator.sendBeacon(`/progress/${bookId}/`, last_read_data);
    } catch (error) {
        console.log("Error sending progress update: ", error);
    }
}