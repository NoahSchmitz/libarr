// Based off sample code from: https://futurepress.github.io/epub.js/examples/spreads.html

var params = URLSearchParams && new URLSearchParams(document.location.search.substring(1));
var url = params && params.get("url") && decodeURIComponent(params.get("url"));
var currentSectionIndex = (params && params.get("loc")) ? params.get("loc") : undefined;

var medium = document.getElementsByName('medium')[0].content

if (medium === 'ebook') {
    var epubFilepath = document.getElementsByName('bookFilepath')[0].content
    var epubURL = 'http://127.0.0.1:8000/books/ebooks/' + epubFilepath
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
            let nextNav, prevNav, nextLabel, prevLabel;
            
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
        height: "100%",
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
}

// Audio Playback
const audio = document.getElementById("audio-player");
var play = document.getElementById("play");
var pause = document.getElementById("pause");
var playing = false;

play.addEventListener("click", function (e) {
    play.style.display = "none";
    pause.style.display = "block";
    playing = true;
    playAudio();
    e.preventDefault();
}, false);

pause.addEventListener("click", function (e) {
    pauseAudio();
    pause.style.display = "none";
    play.style.display = "block";
    playing = false;
    if (sleepTimerRunning) {
        showToast("Ending Sleep Timer");
        clearPreviousTimer();
        sleepTimerRunning = false;
    }
    e.preventDefault();
}, false);

function playAudio() {
  audio.play();
}

function pauseAudio() {
  audio.pause();
}

const volumeControl = document.getElementById("volumeControl");
const volumeValue = document.getElementById("volumeValue");
volumeControl.addEventListener("input", function() {
    audio.volume = parseFloat(volumeControl.value);
    volumeValue.textContent = Math.trunc(volumeControl.value * 100) + '%';
});

const speedControl = document.getElementById("speedControl");
const speedValue = document.getElementById("speedValue");
speedControl.addEventListener("input", function() {
    audio.playbackRate = parseFloat(speedControl.value);
    speedValue.textContent = speedControl.value + 'x';
});

var collapseAudio = document.getElementById("collapse");
var expandAudio = document.getElementById("expand");
var audioPlayer = document.getElementById("audioplayer");
var sleepTimer = document.getElementById("sleep-timer-ui");

function collapse() {
    audioPlayer.style.display = "none";
    sleepTimer.style.display = "none";
    collapseAudio.style.display = "none";
    expandAudio.style.display = "block";
}

function expand() {
    audioPlayer.style.display = "flex";
    sleepTimer.style.display = "flex";
    expandAudio.style.display = "none";
    collapseAudio.style.display = "block";
}

collapseAudio.addEventListener("click", collapse);

expandAudio.addEventListener("click", expand);


// Sleep Timer

const sleepTimerInput = document.getElementById('sleep-timer-duration');
const timerValue = document.getElementById('timer-value');
const startTimerButton = document.getElementById('sleep-timer');
const toast = document.getElementById('toast');

let timer;
let fadeInterval;

sleepTimerInput.addEventListener('input', () => {
    timerValue.textContent = sleepTimerInput.value;
});

var sleepTimerRunning = false;
// Start timer when button is clicked
startTimerButton.addEventListener('click', () => {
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
            pauseAudio();
            clearInterval(fadeInterval);
            audio.volume = initialVolume; // Reset volume for future
        }
    }, fadeStepTime);
}

function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    toast.classList.remove('hidden');

    setTimeout(() => {
        toast.classList.remove('show');
        toast.classList.add('hidden');
    }, 3000);
}




const track = audio.textTracks[0]; // there's only ever one track, presumably
// track is in "showing" so it fires `cuechange` event
track.mode = 'showing';

let highlightIndex = 0;
let previousHighlights = []; // Array to store all previous highlights
let occurrenceCounts = {}; // Object to keep track of word occurrences across cue changes

// Wisparsyncing logic
track.addEventListener('cuechange', () => {
    // clear  previous highlights
    previousHighlights.forEach((highlight) => {
        highlight.parentNode.removeChild(highlight);
        console.log(`Removed highlight with id: ${highlight.id}`);
    });
    previousHighlights = []; // Reset after clearing

    // Wait for DOM to repaint
    requestAnimationFrame(() => {
        // if there are active cues - apply new highlights
        const activeCues = track.activeCues;
        if (activeCues && activeCues.length > 0) {
            Array.from(activeCues).forEach((cue) => {
                let word = cue.text;
                let wordKey = word.toLowerCase(); // Use lowercase for occurrenceCounts key

                // Determine which occurrence to highlight for this word
                let occurrenceToHighlight = (occurrenceCounts[wordKey] || 0) + 1;
                let currentOccurrence = 0; // Counter for occurrences found

                function traverseNodes(node) {
                    if (currentOccurrence >= occurrenceToHighlight) return; // Stop traversal if we've highlighted the desired occurrence
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        for (let child of node.childNodes) {
                            traverseNodes(child);
                            if (currentOccurrence >= occurrenceToHighlight) return; // Stop traversal if we've highlighted the desired occurrence
                        }
                    } else if (node.nodeType === Node.TEXT_NODE) {
                        const regex = new RegExp(`\\b${word}\\b`, 'gi');
                        let match;
                        while ((match = regex.exec(node.nodeValue)) !== null) {
                            currentOccurrence++;
                            if (currentOccurrence === occurrenceToHighlight) {
                                const range = contents.document.createRange();
                                range.setStart(node, match.index);
                                range.setEnd(node, match.index + match[0].length);

                                const rects = range.getClientRects();

                                for (let rect of rects) {
                                    createHighlightOverlay(rect, contents);
                                }

                                // Update occurrenceCounts for this word
                                occurrenceCounts[wordKey] = (occurrenceCounts[wordKey] || 0) + 1;

                                // Break out of the loop and traversal
                                return;
                            }
                        }
                    }
                }
                traverseNodes(contents.document.body);
            });
        }
    });
});

rendition.hooks.content.register(function(contents) {
    // Rough framework for annotations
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

// create a highlight overlay over word
function createHighlightOverlay(rect, contents) {
    const highlight = contents.document.createElement("div");
    highlight.id = `highlight-${highlightIndex}`;
    highlightIndex++;

    highlight.style.position = "absolute";
    highlight.style.left = `${rect.left + contents.document.defaultView.pageXOffset}px`;
    highlight.style.top = `${rect.top + contents.document.defaultView.pageYOffset}px`;
    highlight.style.width = `${rect.width}px`;
    highlight.style.height = `${rect.height}px`;
    highlight.style.backgroundColor = "rgba(173, 216, 230, 0.5)"; // Light blue with transparency
    highlight.style.pointerEvents = "none"; // Allow click pass through
    highlight.style.zIndex = "9999"; // Ensure its on top

    contents.document.body.appendChild(highlight);

    previousHighlights.push(highlight);
}

rendition.on('relocated', function(location) {
    occurrenceCounts = {}; // Reset counts on chapter change
});