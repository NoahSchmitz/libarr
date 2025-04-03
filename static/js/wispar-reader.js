// Based off sample code from: https://futurepress.github.io/epub.js/examples/spreads.html

var params = URLSearchParams && new URLSearchParams(document.location.search.substring(1));
var url = params && params.get("url") && decodeURIComponent(params.get("url"));
var currentSectionIndex = (params && params.get("loc")) ? params.get("loc") : undefined;

var medium = document.getElementsByName('medium')[0].content;
var audioLocationSeconds = document.getElementsByName('audio_location')[0].content;
var ebookLocationCFI = document.getElementsByName('ebook_location')[0].content;
// TODO: Initialize from DB
var vtt_location = 0;
var bookId = document.getElementsByName('book_id')[0].content;
var epubFilepath = document.getElementsByName('bookFilepath')[0].content;
var epubURL = '/books/ebooks/' + epubFilepath;
var rendition = undefined;
var audioDuration = undefined;
var book = ePub(epubURL);
var currentEOP = undefined;
var eopCue = '';
var next = document.getElementById("next");
var prev = document.getElementById("prev");
const overlay = document.getElementById('overlay');
var custom_epub_default = document.getElementsByName('custom-epub-default')[0].content;

// Render book to veiwer div
rendition = book.renderTo("viewer", {
    width: "100%",
    height: "100%",
    spread: "always",
});

rendition.themes.default({
    '.active': {
        'background-color': 'lightblue'
    },
});

const currentTheme = localStorage.getItem('theme') ? localStorage.getItem('theme') : null;

rendition.display(ebookLocationCFI != 'None' ? ebookLocationCFI : undefined).then((section) => {
    if (custom_epub_default) {
        if (custom_epub_default === 'True') {
            rendition.themes.select(currentTheme.replace(' ', '-'));
        }
    }
    rendition.themes.fontSize("100%");
})
rendition.themes.register("Classic-Light", "/static/injected.css");
rendition.themes.register("Modern-Light", "/static/injected.css");
rendition.themes.register("Modern-Dark", "/static/injected.css");
rendition.themes.register("Classic-Dark", "/static/injected.css");
rendition.themes.register("Urban-Fog", "/static/injected.css");
rendition.themes.register("Paperwhite", "/static/injected.css");
rendition.themes.register("Void-Luminescence", "/static/injected.css");
rendition.themes.register("Ocean-Depths", "/static/injected.css");
rendition.themes.register("Emerald-Canopy", "/static/injected.css");
rendition.themes.register("Twilight-Bloom", "/static/injected.css");
rendition.themes.register("Frosted-Horizon", "/static/injected.css");
rendition.themes.register("Sunset-Marina", "/static/injected.css");
rendition.themes.register("Skyline-Mist", "/static/injected.css");
rendition.themes.register("Velvet-Dusk", "/static/injected.css");
rendition.themes.register("Meadow-Breeze", "/static/injected.css");
rendition.themes.register("Golden-Ember", "/static/injected.css");
rendition.themes.register("Seafoam-Serenity", "/static/injected.css");
rendition.themes.register("Desert-Mirage", "/static/injected.css");
rendition.themes.register("Golden-Harvest", "/static/injected.css");
rendition.themes.register("Stormy-Harbor", "/static/injected.css");
rendition.themes.register("Charcoal-Ember", "/static/injected.css");
rendition.themes.register("Sunlit-Blush", "/static/injected.css");
rendition.themes.register("Autumn-Fog", "/static/injected.css");

const fontSize = document.getElementById("font-size");
const fontValue = document.getElementById("font-value");
const fontBtn = document.getElementById("font-size-btn");

fontSize.addEventListener("input", function () {
    rendition.themes.fontSize(Math.trunc(fontSize.value * 100) + '%')
    fontValue.textContent = Math.trunc(fontSize.value * 100) + '%';
});

fontBtn.addEventListener("click", function () {
    if (fontSize.style.visibility !== "visible") {
        fontSize.style.visibility = "visible";
        fontValue.style.visibility = "visible";
        fontSize.style.opacity = "1";
        fontValue.style.opacity = "1";
    } else {
        fontSize.style.visibility = "hidden";
        fontValue.style.visibility = "hidden";
        fontSize.style.opacity = "0";
        fontValue.style.opacity = "0";
    }
});

// When the book is ready, define navigation gui and buttons
book.ready.then(() => {
    fetchOrGenerateLocations(bookId);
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

    rendition.on("keyup", keyListener);
    document.addEventListener("keyup", keyListener, false);
})

// Hide Next/Prev if at beggining or end
rendition.on("relocated", function (location) {
    console.log('RELOCATED');
    updateEndOfPage(location);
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
                console.log("Beggining of Page: ", rendition ? rendition.currentLocation().start.cfi : null);
                console.log("Bookmark         : ", cfi);
                console.log("End of Page      : ", rendition ? rendition.currentLocation().end.cfi : null)
                let after_page_start = epub_location.compare(cfi, rendition ? rendition.currentLocation().start.cfi : null);
                let before_page_end = epub_location.compare(rendition ? rendition.currentLocation().end.cfi : null, cfi);
                if (after_page_start && before_page_end) {
                    console.log("No bkmrk on page");
                } else {
                    currentPageIsBookmark = true;
                    
                }
            }
        }
    });
    if (currentPageIsBookmark) {
        pageIsBookmarked();
    } else {
        pageIsNotBookmarked();
    }
});

var isFullscreen = false;
var fullscreen = document.getElementById("fullscreen");
// Attach event listener to the button
if (fullscreen) {
    fullscreen.addEventListener("click", toggleFullscreen);
    fullscreen.style.display = "flex";
}

var navigation = document.getElementById("navigation");
var readerRow = document.getElementById("reader-row");
var view = document.getElementById("viewer");
var sidebar = document.getElementById("sidebar");
let toggleButton = document.getElementById("toggleSidebar");

document.addEventListener("fullscreenchange", function () {
    if (document.fullscreenElement) {
        readerRow.style.maxWidth = "100vw";
        navigation.style.display = "none";
        sidebar.style.display = "none";
        view.style.maxWidth = "75vw";
        toggleButton.style.opacity = 0;
        isFullscreen = true;
    } else {
        readerRow.style.paddingBottom = "0rem";
        readerRow.style.maxWidth = "100%";
        readerRow.style.width = "unset";
        navigation.style.display = "flex";
        sidebar.style.display = "flex";
        view.style.maxWidth = "75vw";
        toggleButton.style.opacity = 1;
        isFullscreen = false;
    }
});

function toggleFullscreen () {
    if (isFullscreen) {
        document.exitFullscreen();
    }else {
        document.documentElement.requestFullscreen();
    }
    rendition.resize();
}

function updateEndOfPage(location) {
    currentEOP = location.end.cfi;
    //console.log('Updating EOP: ', currentEOP.toString());
    const regex = /\[(cue-\d+)\]/;
    let match = currentEOP.toString().match(regex);

    if (match) {
        const cueString = match[1];
        eopCue = cueString;
        console.log('New EOP: ' + cueString);
    } else {
        eopCue = `cue-${(Number(eopCue.split('-')[1]) + 332)}`;
    }
}

// One the navigation is loaded, make TOC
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

    // Annotations
    Array.from(document.getElementById('bookmarks').options).forEach(function (annotation) {
        var cfi = annotation.value;

        if (cfi && cfi !== "Bookmarks") {
            // Check if the option text starts with "H-"
            if (annotation.textContent.trim().indexOf("H-") === 0) {
                rendition.annotations.highlight(cfi, {}, function (e) {
                    //console.log("Re-highlighted", e.target);
                });
            }
        }
    });
});

window.addEventListener("unload", unloadBook);

async function unloadBook() {
    try {
        update_last_read_position()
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

// Reference to the popup element
const popup = document.getElementById('textPopup');
const defineBtn = document.getElementById('defineBtn');
const wikiBtn = document.getElementById('wikiBtn');
const highlightBtn = document.getElementById('highlightBtn');
const bookmarkBtn = document.getElementById('bookmarkBtn');

// Update the button actions based on the current selected text.
function updateButtons(selectedText, cfiRange) {
    defineBtn.onclick = () => queryDictionary(selectedText);
    wikiBtn.onclick = () => searchWikipedia(selectedText);
    highlightBtn.onclick = () => saveHighlight(selectedText, cfiRange);
    bookmarkBtn.onclick = () => bookmark(selectedText, cfiRange);
}

// Display the popup at the given coordinates.
function showPopup(x, y, selectedText, cfiRange) {
    console.log(selectedText);
    updateButtons(selectedText, cfiRange);
    popup.style.left = x + 'px';
    popup.style.top = y + 'px';
    popup.style.display = 'block';
}

// Hide the popup.
function hidePopup() {
    popup.style.display = 'none';
    document.getElementById("definition").style.display = 'none';
}

rendition.on("selected", function(cfiRange, contents, e) {
    setTimeout(() => {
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
            console.log(left, right, top, bottom);

            showPopup(left, bottom, selectedText, cfiRange);
        }
    }, 10);
    contents.document.addEventListener('mousedown', function () {
        hidePopup();
    });
});
  
function saveHighlight(selectedText, cfiRange) {
    // This does the epub.js built in highlighting
    rendition.annotations.highlight(cfiRange, {}, function (e) {
        //console.log("highlight clicked", e.target);
    });

    // Get the selected text and add it as a highlight option
    book.getRange(cfiRange).then(function (range) {
        if (range) {
            var text = range.toString();
            var displayText = "H- " + text.slice(0, 20) + '...';
            var option = document.createElement('option');
            option.textContent = displayText;
            option.value = cfiRange;
            // Append the option to the bookmarks dropdown
            document.getElementById('bookmarks').appendChild(option);
            saveTitleLocation('custom_bookmark', cfiRange, displayText);
        }
    });
}



// Function to call the dictionary API for the selected word.
function queryDictionary(word) {
    // Construct the URL to the Django endpoint
    const url = '/define/' + encodeURIComponent(word);
    fetch(url)
        .then(response => {
            // Check if the request was successful
            if (!response.ok) {
                document.getElementById("definition").innerHTML = "Word not found";
                document.getElementById("definition").style.display = 'block';
            }
            return response.text(); // Parse the response as text
        })
        .then(definition => {
            console.log("Definition:", definition);
            // Place the definition into an element on your page
            document.getElementById("definition").innerHTML = definition;
            document.getElementById("definition").style.display = 'block';
        })
        .catch(error => {
            console.error('Error:', error);
            document.getElementById("definition").innerHTML = "Error: " + error.message;
            document.getElementById("definition").style.display = 'block';
        });
}

// Function to open a Wikipedia search for the selected word.
function searchWikipedia(word) {
    const url = 'https://en.wikipedia.org/wiki/Special:Search?search=' + encodeURIComponent(word);
    window.open(url, '_blank');
}

// Optional: Hide the popup when clicking elsewhere.
document.addEventListener('click', function (e) {
    if (!popup.contains(e.target)) {
        hidePopup();
    }
});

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
                //console.log('Touch Event End');
                end = event.changedTouches[0];
                const bound = el.getBoundingClientRect();
                const hr = (end.screenX - start.screenX) / bound.width;
                const vr = Math.abs((end.screenY - start.screenY) / bound.height);
                //console.log(`hr: ${hr}/.005, vr: ${vr}/.03`);
                if (hr > 0.005 && vr > .005) return rendition.prev();
                if (hr < -0.005 && vr > .005) return rendition.next();
            });
        }
    });
}

function bookmark(selectedText, cfiRange) {
    // Get the selected text and add it as a bookmark option
    book.getRange(cfiRange).then(function (range) {
        if (range) {
            console.log(selectedText);
            
            var displayText = "B- " + selectedText.slice(0, 20) + '...';
            var option = document.createElement('option');
            option.textContent = displayText;
            option.value = cfiRange;
            // Append the option to the bookmarks dropdown
            document.getElementById('bookmarks').appendChild(option);
            saveTitleLocation('highlight', cfiRange, displayText);
        }
    });
    hidePopup();
}

// When a bookmark is selected, jump to that location
document.getElementById('bookmarks').addEventListener("change", function (e) {
    var selectEl = e.target;
    var selectedOption = selectEl.options[selectEl.selectedIndex];
    var cfi = selectedOption.value;
    if (cfi && cfi !== "Bookmarks") {
        rendition.display(cfi).then(function () {
            console.log(selectedOption.textContent);
            // Check if the option text starts with "H-"
            if (selectedOption.textContent.trim().indexOf("H-") === 0) {
                console.log('HIGHLIGHT!!!');
                rendition.annotations.highlight(cfi, {}, function (e) {
                    console.log("Re-highlighted", e.target);
                });
            }
        });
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
    data.append('vtt_location', 0);
    data.append('progress_percentage', 0);
    var bookId = document.getElementsByName('book_id')[0].content;
    navigator.sendBeacon(`/books/bookmarks/${bookId}/`, data);
}

// Optional: Hide the popup when clicking elsewhere.
document.addEventListener('click', function (e) {
    if (!popup.contains(e.target)) {
        hidePopup();
    }
});

// Audio Playback
const audio = document.getElementById("audio-player");
var track = undefined;
if (audio) {
    overlay.style.display = 'block';
    const trackElement = document.getElementById('textTrack');
    // This triggers loading the VTT file, hidden tells the audio element we won't be displaying the subs in the audio element. 
    trackElement.track.mode = "hidden";
    audio.onloadedmetadata = function () {
        trackElement
        audioDuration = audio.duration

        var play = document.getElementById("play");
        var pause = document.getElementById("pause");
        var playing = false;
        if (audioLocationSeconds) {
            audio.currentTime = audioLocationSeconds !== "None" ? audioLocationSeconds : 0
            console.log(audioLocationSeconds);
        }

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

        // Fast Forward and Rewind functionality
        const rewindButton = document.getElementById("rewind");
        const fastForwardButton = document.getElementById("fastforward");

        rewindButton.addEventListener("click", function (e) {
            // Move back 10 seconds, but not below 0.
            audio.currentTime = Math.max(0, audio.currentTime - 10);
            e.preventDefault();
        });

        fastForwardButton.addEventListener("click", function (e) {
            // Move forward 30 seconds, but not past the audio duration.
            audio.currentTime = Math.min(audio.duration, audio.currentTime + 30);
            e.preventDefault();
        });


    const volumeControl = document.getElementById("volumeControl");
    const volumeValue = document.getElementById("volumeValue");
    volumeControl.addEventListener("input", function () {
        audio.volume = parseFloat(volumeControl.value);
        volumeValue.textContent = Math.trunc(volumeControl.value * 100) + '%';
    });

    const speedControl = document.getElementById("speedControl");
    const speedValue = document.getElementById("speedValue");
    speedControl.addEventListener("input", function () {
        audio.playbackRate = parseFloat(speedControl.value);
        speedValue.textContent = speedControl.value + 'x';
    });

        var collapseAudio = document.getElementById("collapse");
        var expandAudio = document.getElementById("expand");
        var audioPlayer = document.getElementById("audioplayer");
        var sleepTimer = document.getElementById("sleep-timer-ui");
        var playerBar = document.getElementById("player-bar")
        var controlRow = document.getElementById("control-row");
        var progressContainer = document.getElementById('progress-container');

        function collapse() {
            audioPlayer.style.display = "none";
            sleepTimer.style.display = "none";
            collapseAudio.style.display = "none";
            expandAudio.style.display = "block";
            playerBar.style.backgroundColor = "transparent"
            progressContainer.style.display = "none"
        }

        function expand() {
            audioPlayer.style.display = "flex";
            sleepTimer.style.display = "flex";
            expandAudio.style.display = "none";
            collapseAudio.style.display = "block";
            playerBar.style.backgroundColor = "rgba(var(--background-color), 0.75)"
            progressContainer.style.display = "block"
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
            console.log("Audio Load Event")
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
        progressContainer.addEventListener('click', (e) => {
            const rect = progressContainer.getBoundingClientRect();
            const clickX = e.clientX - rect.left; // X position of the click relative to the progress bar
            const progressBarWidth = rect.width; // Total width of the progress bar
            //console.log("seeking to: " + formatTime(clickX / progressBarWidth * audio.duration) + ", " + (clickX / progressBarWidth) * 100 + "%");
            const seekTime = clickX / progressBarWidth * audio.duration; // Calculate the seek time

            //console.log(formatTime(audio.currentTime))
            // Ensure the seek time is within valid bounds
            audio.currentTime = seekTime;//Math.max(0, Math.min(seekTime, audio.duration));
            //console.log(formatTime(audio.currentTime))
        });

        // Update progress bar and time displays
        function updateProgress() {
            const progress = (audio.currentTime / audio.duration) * 100;
            progressBar.style.width = `${progress}%`;
            currentTimeDisplay.textContent = formatTime(audio.currentTime);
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
    }


    rendition.on('rendered', (rendition, iframe) => {
        console.log("Rendition loaded, awaiting audio/vtt");
        // Check if the track is already loaded
        if (trackElement.readyState === 2) { // 2 = LOADED
            overlay.style.display = 'none';
            processCues(trackElement.track, iframe);
        } else if (trackElement.readyState === 3) {
            overlay.style.display = 'none';
        } else {
            // Listen for the 'load' event on the track element
            trackElement.addEventListener('load', () => {
                overlay.style.display = 'none';
                processCues(trackElement.track, iframe);
            });
        }
    });
}



async function processCues(textTrack, iframe) {
    if (textTrack && iframe) {
        console.log('Cues Ready');

        const targetDiv = iframe.document.querySelector('body');
        var cues = textTrack.cues;
        console.log("Number oof Cues: ", cues.length);
        Array.from(cues).forEach((cue, index) => {
            cue.id = `cue-${index}`; // Add custom ID property
        });

        const paragraphs = Array.from(targetDiv.querySelectorAll('p'));

        // Normalization function
        const normalize = (text) => {
            return text
                .toLowerCase()
                // Handle all quote variants and apostrophes
                .replace(/['‘’´`"“”«»„‟(){}[\]〈〉]/g, '')
                // Replace all punctuation with spaces
                .replace(/[.,!?;:–—‐‑‒−±§©®…]/g, ' ')
                // Handle hyphenated words and dashes
                .replace(/-+/g, ' ')
                // Collapse whitespace
                .replace(/\s+/g, ' ')
                .trim();
        };

        // Prepare word sequence with original text and positions
        const wordEntries = [];
        paragraphs.forEach((p, paraIndex) => {
            const parts = p.textContent.split(/[\s-\u2014]+/); // Splits on spaces, hyphens, and em dashes
            parts.forEach((part, partIndex) => {
                if (part) { // Ensures empty strings are not processed
                    const normalizedPart = normalize(part);
                    // Skip the word if it's an asterisk (*)
                    if (normalizedPart === "*") return;
                    wordEntries.push({
                        paraIndex,
                        partIndex,
                        original: part,
                        normalized: normalizedPart
                    });
                }
            });
        });

        //console.log(wordEntries.length);

        // Two-pointer alignment
        let cuePointer = vtt_location;
        if (eopCue) {
            var loadedCueSpans = eopCue.split('-')[1];
            console.log('Last loaded span: ' + loadedCueSpans);
        }
        let wordPointer = 0;
        const matches = new Map();
        //while (cuePointer < 800 && wordPointer < 700) {
        while ((cuePointer < cues.length) && wordPointer < wordEntries.length) {
            //console.log(normalize(cues[cuePointer].text));
            const cueText = normalize(cues[cuePointer].text);
            const wordEntry = wordEntries[wordPointer];
            let skippedCues = 0;
            //console.log(`       Cue: ${cuePointer}-${cueText} <-> Word: ${wordPointer}-${wordEntry.original}`);

            // Match found
            if (cueText === wordEntry.normalized) {
                matches.set(wordPointer, cuePointer);
                //console.log(`Match: Cue ${cuePointer} <-> Word ${wordPointer} (${wordEntry.original})`);

                // Move both pointers forward
                cuePointer++;
                wordPointer++;
            }
            // cue + 1 === word
            else if (normalize(cues[cuePointer + 1].text) === wordEntry.normalized) {
                matches.set(wordPointer, cuePointer);
                //console.log(`Match: Cue ${cuePointer} <-> Word ${wordPointer} (${wordEntry.original})`);

                cuePointer++;
                cuePointer++;
                wordPointer++;
            }
            // cue === word + 1
            else if (cueText === wordEntries[wordPointer + 1].normalized) {
                matches.set(wordPointer, cuePointer);
                //console.log(`Match: Cue ${cuePointer} <-> Word ${wordPointer} (${wordEntry.original})`);

                cuePointer++;
                wordPointer++;
                wordPointer++;
            }
            else {
                cuePointer++;
                skippedCues++;

                if (skippedCues > 10) {
                    console.log('Ten Cues skipped resetting pointers...')
                    cuePointer = cuePointer - 10;
                    wordPointer++;
                }
            }
        }
        // Apply spans to matched words
        paragraphs.forEach((p, paraIndex) => {
            const parts = p.textContent.split(/(\s+)/);
            let wordCounter = 1;

            const newParts = parts.map(part => {
                if (!/\S/.test(part)) return part; // Preserve whitespace

                const entryIndex = wordEntries.findIndex(e =>
                    e.paraIndex === paraIndex &&
                    e.partIndex === wordCounter
                );

                wordCounter++;

                if (entryIndex === -1 || !matches.has(entryIndex)) {
                    return part;
                }

                const span = iframe.document.createElement('span');
                span.id = `cue-${matches.get(entryIndex)}`;
                span.textContent = part;
                return span.outerHTML;
            });

            p.innerHTML = newParts.join('');
        });
        var old_word_highlights = [];
        textTrack.addEventListener('cuechange', () => {
            old_word_highlights.forEach(span => {
                span.classList.remove('active');
            });
            old_word_highlights = [];
            const activeCue = textTrack.activeCues[0];
            if (activeCue) {
                console.log(`Cue: |${activeCue.id}| - EOP: |${eopCue}|`);
                if (activeCue.id === eopCue) {
                    console.log('MATCH - TURN PAGE!');

                    book.package.metadata.direction === "rtl" ? rendition.prev() : rendition.next();

                    // Create a new button 'click' event
                    //var event = new Event('click');
                    // Dispatch it.
                    //next.dispatchEvent(event);

                    textTrack.removeCue(activeCue);
                }
                const span = targetDiv.querySelector(`#${activeCue.id}`);
                if (span) {
                    if (span.previousElementSibling) {
                        span.previousElementSibling.classList.remove('active');
                    }
                    //console.log("found span #:" + `${activeCue.id}`);
                    span.classList.add('active'); // Add a class for styling
                    old_word_highlights.push(span);
                }
            }
        });
    }
    console.log('Done Proccessing Cues...');
    if (rendition) {
        updateEndOfPage(rendition.currentLocation());
    }
}

// loop to update user progress every 5 minutes in the database
const updateInterval = 300000
setTimeout(function () {
    setInterval(update_last_read_position, updateInterval)
}, updateInterval)


function update_last_read_position() {

    const last_read_data = new FormData();
    last_read_data.append('csrfmiddlewaretoken', getCSRFToken());
    if (audio) {
        last_read_data.append('audio_location', audio.currentTime)
    } else {
        last_read_data.append('audio_location', '0');
    }
    last_read_data.append('vtt_location', 0);
    last_read_data.append('text_location', rendition ? rendition.currentLocation().start.cfi : null);
    last_read_data.append('progress_percentage', get_percentage_progress(audio, rendition))
    //send http request to update database
    navigator.sendBeacon(`/books/progress/${document.getElementsByName('book_id')[0].content}/`, last_read_data);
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

function get_percentage_progress(audio_player, rendition) {
    // Calculate audio progress
    let audio_progress = 0
    if (audio_player) {
        const total_length = audioDuration ? audioDuration : 1
        const current_time = audio_player.currentTime ? audio_player.currentTime : 0
        audio_progress = Number(current_time / total_length * 100)
    }

    let epub_progress = 0
    if (rendition) {
        epub_progress = book.locations.percentageFromCfi(rendition.currentLocation().start.cfi) * 100
    }

    const total_progress = Math.max(epub_progress, audio_progress)
    return total_progress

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

async function fetchOrGenerateLocations(bookId) {
    var locations = undefined
    // Make the GET request
    fetch(`/books/locations/${bookId}/`, {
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
                    fetch(`/books/locations/${bookId}/`, {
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
let bookmarkButton = document.getElementById("bookmark-page");
let notBookmarked = document.getElementById("not-bookmarked");
let isBookmarked = document.getElementById('is-bookmarked');
bookmarkButton.addEventListener("click", function () {
    if (isBookmarked.style.display !== "block") {
        // Bookmarked
        pageIsBookmarked();
        bookmark(("" + rendition ? Math.floor(rendition.currentLocation().start.percentage * 100) + "%" : null), rendition ? rendition.currentLocation().start.cfi : null)
    } else {// Not Bookmarked
        pageIsNotBookmarked();
    }
});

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
