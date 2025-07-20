const TOTAL_PAGES = document.getElementById('pagecount').content;
const pages = new Map();           // Map<index, string|Promise<string>>
const controllers = new Map();     // Map<index, AbortController>
const CHUNK_SIZE = 10;
let pagesDisplayed = 2;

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

document.addEventListener("DOMContentLoaded", function () {
    const bookId = document.getElementsByName('book_id')[0].content;
    let pageIndex = 0;
    if (document.getElementById('comic_location').content) {
        console.log("Prior location found: ", parseInt(document.getElementById('comic_location').content));
        pageIndex = parseInt(document.getElementById('comic_location').content);
    }
    console.log("Initial Page Index: ", pageIndex);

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

    fetchPages();
    const viewer = document.getElementById("viewer");
    const divider = document.getElementById("divider");
    const next = document.getElementById("next");
    const prev = document.getElementById("prev");
    const leftPage = document.getElementsByClassName('left-page')[0];
    const rightPage = document.getElementsByClassName('right-page')[0];
    const singlePageOverride = document.getElementById('single-page');
    // console.log("Total Pages: ", TOTAL_PAGES);

    leftPage.addEventListener('contextmenu', e => e.preventDefault());
    rightPage.addEventListener('contextmenu', e => e.preventDefault());

    function determineSpread() {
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

    singlePageOverride.addEventListener('change', function () {
        // console.log("Toggled!");
        determineSpread();
    });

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

        determineSpread();
        checkIfPageIsBookmark();
        leftPage.style.display = "block";
        rightPage.style.display = "block";
        // console.log(`Page Index: ${pageIndex}`);
        if (pages.size - pageIndex < CHUNK_SIZE / 2) {
            fetchPages();
        }
    }

    function checkIfPageIsBookmark() {
        let pageOption = `B- Page: ${pageIndex}`
        Array.from(document.getElementById('bookmarks').options).every(option => {
            // console.log(`Is ${pageIndex} Bookmarked? ${option.text.trim() === pageOption.trim()}`)
            if (option.text.trim() === pageOption.trim()) {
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

    next.addEventListener("click", function (e) {
        nextPage();
    }, false);

    prev.addEventListener("click", function (e) {
        prevPage();
    }, false);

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

    window.addEventListener("resize", () => {
        // console.log("Window Resizing...");
        determineSpread();
    });

    function hidePopup() {
        const popup = document.getElementById('textPopup');
        popup.style.display = 'none';
    }

    function showHeader() {
        const header = document.querySelector("header");
        //console.log("hidden, showing...");
        header.style.backgroundColor = "rgba(var(--background-color), .95)"
        header.style.boxShadow = "var(--custom-drop-shadow)";
        document.getElementById("navigation").style.display = "flex";
        // if (getDeviceType() === "desktop") {
        //     timeRemaining.style.alignSelf = "unset";
        //     timeRemaining.style.opacity = "1.0";
        // } else {
        //     timeRemaining.style.opacity = "0";
        // }
    }

    function hideHeader() {
        const header = document.querySelector("header");
        //console.log("shown, hiding...");
        header.style.backgroundColor = "transparent";
        header.style.boxShadow = "none";
        document.getElementById("navigation").style.display = "none";
        // timeRemaining.style.alignSelf = "start";
        // timeRemaining.style.opacity = "0.5";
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

        } else {
            setSidebarState("hidden");
            setTimeout(() => {
                //console.log("delayed fullscreen change trigger");
                const viewer = document.getElementById("viewer");
                determineSpread();
                // rendition.resize(viewer.clientWidth, (viewer.clientHeight));
            }, 100);
        }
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
            document.getElementById("viewer").style.backgroundImage = "var(--background-split-page)";
        }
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

    function bookmark(page) {
        var displayText = `B- Page: ${page}`;
        var option = document.createElement('option');
        option.textContent = displayText;
        option.value = `${page}`;
        // Append the option to the bookmarks dropdown
        document.getElementById('bookmarks').appendChild(option);
        saveTitleLocation('bookmark', `${page}`, displayText);
        hidePopup();
    }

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

        async function copyImageToClipboard (img){
            const canvas_img = new Image
            const c = document.createElement('canvas')
            const ctx = c.getContext('2d')

            function setCanvasImage(path,func){
                canvas_img.onload = function(){
                    c.width = this.naturalWidth
                    c.height = this.naturalHeight
                    ctx.drawImage(this,0,0)
                    c.toBlob(blob=>{
                        func(blob)
                    },'image/png')
                }
                canvas_img.src = path
            }

            setCanvasImage(img.src,(imgBlob)=>{
                console.log('doing it!')
                navigator.clipboard.write(
                    [
                        new ClipboardItem({'image/png': imgBlob})
                    ]
                )
                .then(e=>{console.log('Image copied to clipboard')})
                .catch(e=>{console.log(e)})
            })
            hidePopup();
            // showToast(`Page image copied to clipboard`);
            hideHeader();
        };

        function toggleSinglePageOverride () {
            console.log("Checked? ", singlePageOverride.checked == true);
            if (singlePageOverride.checked == true) {
                singlePageOverride.checked = false;
            } else {
                singlePageOverride.checked = true;
            }
            determineSpread();
            hidePopup();
            hideHeader();
        }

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
        
        // ——————————————————————————————————————————————————————————————
        // popup helpers
        // ——————————————————————————————————————————————————————————————
        // Update the button actions based on the current selected text.
        function updateButtons(img, page) {
            const toggleSinglePage = document.getElementById('toggleSinglePage');
            const copyBtn = document.getElementById('copyBtn');

            toggleSinglePage.onclick = () => toggleSinglePageOverride();
            copyBtn.onclick = () => copyImageToClipboard(img);
        }

        function showPopup(x, y, img) {
            // This as is will always be the "left" page
            updateButtons(img, pageIndex);
            adjustPopupPlacement(x, y - 85);
        }

        function adjustPopupPlacement(x, y) {
            const viewer = document.getElementById("viewer");
            const popup = document.getElementById('textPopup');

            // first pass—stick it where we asked
            popup.style.left = x + 'px';
            popup.style.top = y + 'px';
            popup.style.display = 'flex';

            // measure bounds
            const vB = viewer.getBoundingClientRect();
            const pB = popup.getBoundingClientRect();

            let finalX = x;
            let finalY = y;

            // if it overflows right edge
            if (pB.right > vB.right) {
                finalX -= (pB.right - vB.right);
            }
            // if it overflows bottom edge
            if (pB.bottom > vB.bottom) {
                finalY -= (pB.bottom - vB.bottom);
                if (finalY < 0) finalY = 0;
            }

            popup.style.left = finalX + 'px';
            popup.style.top = finalY + 'px';
        }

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
                el.addEventListener('pointerup',   up,   { passive: true });
                return () => {
                el.removeEventListener('pointerdown', down);
                el.removeEventListener('pointerup',   up);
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
                el.addEventListener('pointerdown',   down,   { passive: true });
                el.addEventListener('pointermove',   move,   { passive: true });
                el.addEventListener('pointerup',     cancel, { passive: true });
                el.addEventListener('pointercancel', cancel, { passive: true });
                return () => {
                el.removeEventListener('pointerdown',   down);
                el.removeEventListener('pointermove',   move);
                el.removeEventListener('pointerup',     cancel);
                el.removeEventListener('pointercancel', cancel);
                };
            }

            return { addTapListener, addLongPressListener };
        }

        // ----- usage ------------------------------------------------------------
        const { addTapListener, addLongPressListener } = makePointerHelpers();

        addTapListener(viewer,  e => console.log('tap', e.target));
        addTapListener(viewer,  e => headerToggle());
        
        addLongPressListener(document.body, e => console.log('long‑press', e.target));


        const viewerEl = document.getElementById('viewer');
        if (viewerEl) {
            addLongPressListener(viewerEl, event => {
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
                showPopup(x, y, img);
            }, 150);
        }
    }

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

    let settingsBtn = document.getElementById("ebook-settings-btn");
    let modal = document.getElementById("modal");
    const settingsOverlay = document.getElementById("settings-overlay")

    settingsOverlay.addEventListener('click', closeModal);
    function closeModal() {
        settingsOverlay.style.display = 'none';
        modal.style.display = 'none';
        settingsOverlay.style.display = 'none';
    }

    settingsBtn.addEventListener("click", function (params) {
        showModal();
    });

    function showModal() {
        settingsOverlay.style.display = 'block';
        modal.style.display = 'flex';
    }

    var toc = document.getElementById("toc");
    toc.selectedIndex = 0;
    var docfrag = document.createDocumentFragment();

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
        var index = toc.selectedIndex;
        var page = toc.options[index].getAttribute("ref");
        if (page) {
            // console.log(parseInt(page));
            pageIndex = parseInt(page);
            updatePages();
        }
    };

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
    }

    bookmarkButton.addEventListener("click", function () {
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


    function removeTitleLocation(bookmark_type, page) {
        console.log("removing bkmrk from backend");
        const bookId = document.getElementsByName('book_id')[0].content;
        var data = new FormData();
        data.append('csrfmiddlewaretoken', getCSRFToken());
        data.append('comic_location', pageIndex);
        data.append('bookmark_type', bookmark_type);
        navigator.sendBeacon(`/books/delete-bookmark/${bookId}/`, data);
    }

    const bookmarkSelectBar = document.getElementById('bookmarks');
    // When a bookmark is selected, jump to that location
    bookmarkSelectBar.onchange = function () {
        var index = bookmarkSelectBar.selectedIndex;
        var page = bookmarkSelectBar.options[index].getAttribute("value");
        if (page) {
            pageIndex = parseInt(page);
            updatePages();
        }
    };

    determineSpread();
    checkIfPageIsBookmark();

    // loop to update user progress every 30 seconds in the database
    const updateInterval = 30000

    // 3 seconds
    // const updateInterval = 3000

    setTimeout(function () {
        console.log("firing intervals after 30 seconds...");
        // setInterval(calculateTimeRemaining, updateInterval)
        setInterval(update_last_read_position, updateInterval)
    }, updateInterval)

    async function update_last_read_position() {
        console.log("Updating last read position...");
        // saveTitleLocation('last_read_position', pageIndex, `Last Read Pg: ${pageIndex}`);
        const last_read_data = new FormData();
        last_read_data.append('text_location', "");
        last_read_data.append('audio_location', 0);
        last_read_data.append('comic_location', pageIndex);
        last_read_data.append('csrfmiddlewaretoken', getCSRFToken());
        last_read_data.append('progress_percentage', ((pageIndex / TOTAL_PAGES) * 100));
        last_read_data.append('time_remaining', isFinite(document.getElementsByName("time_remaining")[0].content) ? document.getElementsByName("time_remaining")[0].content : -1)
        last_read_data.append('last_read_at', new Date().toISOString());
        try {
            //send http request to update database
            const bookId = document.getElementsByName('book_id')[0].content;
            // console.log("book id: ", bookId)
            navigator.sendBeacon(`/progress/${bookId}/`, last_read_data);
        } catch (error) {
            console.log("Error sending progress update: ", error);
        }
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
        const bookId = document.getElementsByName('book_id')[0].content;
        navigator.sendBeacon(`/bookmarks/${bookId}/`, data);
    }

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
});