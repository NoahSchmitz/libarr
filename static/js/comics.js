document.addEventListener("DOMContentLoaded", function () {
    const blobs = Array.from(document.images);
    const pages = blobs.sort((a, b) => {
        // ensure case‑insensitive alphabetical order
        return a.id.toLowerCase().localeCompare(b.id.toLowerCase());
    });


    let pageIndex = 0;
    let leftPage = pages[pageIndex];
    let rightPage = pages[pageIndex + 1];
    const totalPages = pages.length;
    console.log("Total Pages: ", totalPages);

    function determineSpread() {
        const viewer = document.getElementById("viewer");
        const divider = document.getElementById("divider");
        if (window.innerWidth > window.innerHeight) {
            //console.log("Landscape!");
            leftPage.style.display = 'block';
            leftPage.classList.remove('single');
            rightPage.style.display = 'block';
            divider.style.display = "block";
            viewer.style.backgroundImage = "var(--background-split-page)";
        } else {
            //console.log("Portrait!");
            leftPage.style.display = 'block';
            leftPage.classList.add('single');
            rightPage.style.display = 'none';
            divider.style.display = "none";
            viewer.style.backgroundImage = "none";
        }
    }


    function updatePages() {
        leftPage.style.display = 'none';
        rightPage.style.display = 'none';

        leftPage = pages[pageIndex];
        rightPage = pages[pageIndex + 1];

        determineSpread()
        console.log("Index: ", pageIndex);
    }

    function nextPage() {
        if (pageIndex + 2 < totalPages) {
            pageIndex = pageIndex + 2;
        } else {
            pageIndex = totalPages - 2;
        }
        updatePages();
    }

    function prevPage() {
        if (pageIndex - 2 > 0) {
            pageIndex = pageIndex - 2;
        } else {
            pageIndex = 0;
        }
        updatePages();
    }

    const next = document.getElementById("next");
    next.addEventListener("click", function (e) {
        nextPage();
    }, false);
    const prev = document.getElementById("prev");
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

    updatePages();
});