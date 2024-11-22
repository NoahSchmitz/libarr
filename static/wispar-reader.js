// Based off sample code from: https://futurepress.github.io/epub.js/examples/spreads.html

var params = URLSearchParams && new URLSearchParams(document.location.search.substring(1));
var url = params && params.get("url") && decodeURIComponent(params.get("url"));
var currentSectionIndex = (params && params.get("loc")) ? params.get("loc") : undefined;

var epubFilepath = document.getElementsByName('epubFilepath')[0].content

var epubURL = 'http://127.0.0.1:8000/serve_epub/' + epubFilepath

var book = ePub(epubURL);

// Mobile Start
if (window.matchMedia("(max-width: 600px)").matches) {
    var rendition = book.renderTo("viewer", {
        flow: "scrolled-doc",
        width: "100%",
        fullsize: true
    });

    rendition.display(currentSectionIndex);


    var next = document.getElementById("next");
    next.addEventListener("click", function (e) {
        rendition.next();
        e.preventDefault();
    }, false);

    var prev = document.getElementById("prev");
    prev.addEventListener("click", function (e) {
        rendition.prev();
        e.preventDefault();
    }, false);

    rendition.on("relocated", function (location) {
        console.log(location);
    });

    rendition.on("rendered", function (section) {
        var nextSection = section.next();
        var prevSection = section.prev();

        if (nextSection) {
            nextNav = book.navigation.get(nextSection.href);

            if (nextNav) {
                nextLabel = nextNav.label;
            } else {
                nextLabel = "next";
            }

            next.textContent = nextLabel + " »";
        } else {
            next.textContent = "";
        }

        if (prevSection) {
            prevNav = book.navigation.get(prevSection.href);

            if (prevNav) {
                prevLabel = prevNav.label;
            } else {
                prevLabel = "previous";
            }

            prev.textContent = "« " + prevLabel;
        } else {
            prev.textContent = "";
        }

    });

    // Non Mobile
} else {
    var rendition = book.renderTo("viewer", {
        width: "100%",
        height: 600,
        spread: "always",
    });
    rendition.display(currentSectionIndex);

    book.ready.then(() => {

        var next = document.getElementById("next");

        next.addEventListener("click", function (e) {
            book.package.metadata.direction === "rtl" ? rendition.prev() : rendition.next();
            e.preventDefault();
        }, false);

        var prev = document.getElementById("prev");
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

        rendition.on("keyup", keyListener);
        document.addEventListener("keyup", keyListener, false);

    })

    var title = document.getElementById("title");

    rendition.on("rendered", function (section) {
        var current = book.navigation && book.navigation.get(section.href);

        if (current) {
            var $select = document.getElementById("toc");
            var $selected = $select.querySelector("option[selected]");
            if ($selected) {
                $selected.removeAttribute("selected");
            }

            var $options = $select.querySelectorAll("option");
            for (var i = 0; i < $options.length; ++i) {
                let selected = $options[i].getAttribute("ref") === current.href;
                if (selected) {
                    $options[i].setAttribute("selected", "");
                }
            }
        }

    });

    rendition.on("relocated", function (location) {
        console.log(location);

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

    });

    rendition.on("layout", function (layout) {
        let viewer = document.getElementById("viewer");

        if (layout.spread) {
            viewer.classList.remove('single');
        } else {
            viewer.classList.add('single');
        }
    });

    window.addEventListener("unload", function () {
        try {
            this.book.destroy();
            console.log("unloading");
        } catch (error) {
            console.log("Failed to unload book: ");
            console.error();
        }
    });

    
}
book.loaded.navigation.then(function (toc) {
    var $select = document.getElementById("toc"),
        docfrag = document.createDocumentFragment();

    toc.forEach(function (chapter) {
        var option = document.createElement("option");
        option.textContent = chapter.label;
        option.setAttribute("ref", chapter.href);

        docfrag.appendChild(option);
    });

    $select.appendChild(docfrag);

    $select.onchange = function () {
        var index = $select.selectedIndex,
            url = $select.options[index].getAttribute("ref");
        rendition.display(url);
        return false;
    };

});

// Rough framework for annotations
rendition.hooks.content.register(function(contents) {
    contents.document.addEventListener("mouseup", function() {
        // detect text selection
        const selection = contents.document.getSelection();
        
        if (selection && selection.toString().length > 0) {
            // Highlight selected text
            const range = selection.getRangeAt(0);
            const highlight = contents.document.createElement("span");
            
            highlight.style.backgroundColor = "yellow";
            highlight.style.color = "black";
            try {
                range.surroundContents(highlight);
            } catch (error) {
                //this throws if portions are already highlighted
            }

            // Clear selection
            selection.removeAllRanges();

            // current section info using rendition.currentLocation()
            const currentLocation = rendition.currentLocation();
            const chapter = currentLocation && currentLocation.start.cfi;

            // Save the annotation data
            const saved_highlight = {
                text: range.toString(),
                start: range.startOffset,
                end: range.endOffset,
                chapter: chapter
            };
            // Add highlight to DB!!!
            console.log("Highlight saved:", saved_highlight);

            // click listener for highlight removal
            highlight.addEventListener("click", function() {
                const confirmed = confirm("Remove this highlight?");
                if (confirmed) {
                    // Remove highlight from the DOM
                    const parent = highlight.parentNode;
                    parent.replaceChild(document.createTextNode(highlight.textContent), highlight);

                    // Remove highlight from DB!!!!!!
                    console.log("Annotation removed:", saved_highlight);
                }
            });

        }
    });
});

