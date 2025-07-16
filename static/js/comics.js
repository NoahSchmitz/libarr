let pageObjs = [];
const TOTAL_PAGES = document.getElementById('pagecount').content;

async function prefetchPages() {
    const promises = [];
    for (let i = 0; i < TOTAL_PAGES; i++) {
        // don’t await here—just kick everything off
        // console.log(PAGE_URLS);
        promises.push(
            fetch(PAGE_URLS[i])
                .then(r => r.blob())
                .then(blob => {
                    pageObjs[i] = URL.createObjectURL(blob);
                })
        );
    }
}
document.addEventListener("DOMContentLoaded", function () {
    const viewer = document.getElementById("viewer");
    const divider = document.getElementById("divider");
    const next = document.getElementById("next");
    const prev = document.getElementById("prev");
    const leftPage = document.getElementsByClassName('left-page')[0];
    const rightPage = document.getElementsByClassName('right-page')[0];
    const singlePageOverride = document.getElementById('single-page');

    let pageIndex = 0;
    let pagesDisplayed = 0;
    // console.log("Total Pages: ", TOTAL_PAGES);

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
        console.log("Toggled!");
        determineSpread();
    });

    async function updatePages() {
        // if already prefetched, just grab it
        if (pageObjs[pageIndex]) {
            leftPage.src = pageObjs[pageIndex];
            if (pageIndex + 1 < TOTAL_PAGES) {
                rightPage.src = pageObjs[pageIndex + 1];
            } else {
                rightPage.src = "";
            }
        } else {
            // unlikely once prefetch is done, but fallback to fetch+blob
            const [bL, bR] = await Promise.all([
                fetch(PAGE_URLS[pageIndex]).then(r => r.blob()),
                fetch(PAGE_URLS[pageIndex + 1]).then(r => r.blob()),
            ]);
            pageObjs[pageIndex] = URL.createObjectURL(bL);
            pageObjs[pageIndex + 1] = URL.createObjectURL(bR);
            leftPage.src = pageObjs[pageIndex];
            if (pageIndex + 1 < TOTAL_PAGES) {
                rightPage.src = pageObjs[pageIndex + 1];
            } else {
                rightPage.src = "";
            }
        }
        determineSpread();
        // console.log("Index: ", pageIndex);
    }

    function nextPage() {
        if (pageIndex + 2 < TOTAL_PAGES) {
            pageIndex = pageIndex + pagesDisplayed;
        } else {
            pageIndex = TOTAL_PAGES - pagesDisplayed;
        }
        updatePages();
    }

    function prevPage() {
        if (pageIndex - pagesDisplayed > 0) {
            pageIndex = pageIndex - pagesDisplayed;
        } else {
            pageIndex = 0;
        }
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

    viewer.addEventListener("click", function (contents, e) {
        const header = document.querySelector("header");
        // const timeRemaining = document.getElementById("time_remaining");
        if (document.getElementById("navigation").style.display === "flex") {
            //console.log("shown, hiding...");
            header.style.backgroundColor = "transparent";
            header.style.boxShadow = "none";
            document.getElementById("navigation").style.display = "none";
            // timeRemaining.style.alignSelf = "start";
            // timeRemaining.style.opacity = "0.5";
        } else {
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
    });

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
    }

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
        settingsOverlay.style.display = 'block';
        modal.style.display = 'flex';
    });

    settingsOverlay.addEventListener('click', closeModal);
    settingsOverlay.addEventListener('click', closeModal);
    function closeModal() {
        settingsOverlay.style.display = 'none';
        modal.style.display = 'none';
        settingsOverlay.style.display = 'none';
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
            console.log(parseInt(page));
            pageIndex = parseInt(page);
            updatePages();
        }
    };

    const header = document.querySelector("header");
    header.style.backgroundColor = "transparent"
    document.getElementById("navigation").style.display = "none";
    determineSpread();
    prefetchPages();
});