// Based off sample code from: https://futurepress.github.io/epub.js/examples/spreads.html

var params = URLSearchParams && new URLSearchParams(document.location.search.substring(1));
var url = params && params.get("url") && decodeURIComponent(params.get("url"));
var currentSectionIndex = (params && params.get("loc")) ? params.get("loc") : undefined;

var medium = document.getElementsByName('medium')[0].content
var audioLocationSeconds = document.getElementsByName('audio_location')[0].content
var ebookLocationCFI = document.getElementsByName('ebook_location')[0].content
var bookId = document.getElementsByName('book_id')[0].content
var rendition = undefined
var audioDuration = undefined
var book = undefined

if (medium === 'ebook') {
    var epubFilepath = document.getElementsByName('bookFilepath')[0].content
    var epubURL = '/books/ebooks/' + epubFilepath;
    book = ePub(epubURL);

    book.ready.then(function() {
        fetchOrGenerateLocations(bookId)
    })

    // Mobile Start
    if (window.matchMedia("(max-width: 600px)").matches) {
        rendition = book.renderTo("viewer", {
            flow: "scrolled-doc",
            width: "100%",
            fullsize: true
        });

        rendition.display(ebookLocationCFI != 'None' ? ebookLocationCFI : undefined);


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
            //console.log(location);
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
    } 
    else {
        rendition = book.renderTo("viewer", {
            width: "100%",
            height: "100%",
            spread: "always",
        });
        rendition.display(ebookLocationCFI != 'None' ? ebookLocationCFI : undefined);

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
            //console.log(location);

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

// Audio Playback
const audio = document.getElementById("audio-player");
var track = undefined;
if (audio) {
    audio.onloadedmetadata = function () {
    audioDuration = audio.duration
    
    var play = document.getElementById("play");
    var pause = document.getElementById("pause");
    var playing = false;

    audio.currentTime = audioLocationSeconds !== "None" ? audioLocationSeconds : 0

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
    const track = audio.textTracks[0]; // there's only ever one track, presumably
    }
}

// track is in "showing" so it fires `cuechange` event
if (track) {
    track.mode = 'showing';
}
let previousHighlights = []; // Array to store all previous highlights
var highlightIndex = 0;

// Initialize text nodes and indices
var textNodes = [];
var currentTextNodeIndex = 0;
var currentOffsetInNode = 0;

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
                console.log('Touch Event Start');
            });

            el.addEventListener('touchend', (event) => {
                console.log('Touch Event End');
                end = event.changedTouches[0];
                const bound = el.getBoundingClientRect();
                const hr = (end.screenX - start.screenX) / bound.width;
                const vr = Math.abs((end.screenY - start.screenY) / bound.height);
                console.log(`hr: ${hr}/.005, vr: ${vr}/.03`);
                //if (hr > 0.005 && vr > .015) return rendition.prev();
                //if (hr < -0.005 && vr > .015) return rendition.next();
                if (hr > 0.005 && vr > .005) return rendition.prev();
                if (hr < -0.005 && vr > .005) return rendition.next();
            }); 
        }
    
        // Wisparsyncing logic
        // Function to get all text nodes under an element
        function getTextNodesUnder(el) {
            var n, a = [], walk = contents.document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
            while (n = walk.nextNode()) a.push(n);
            return a;
        }

        // Populate textNodes when content is loaded
        textNodes = getTextNodesUnder(contents.document.body);
        currentTextNodeIndex = 0;
        currentOffsetInNode = 0;

        if (track) {
            track.addEventListener('cuechange', () => {
                // Clear previous highlights
                previousHighlights.forEach((highlight) => {
                    if (highlight && highlight.parentNode) {
                        highlight.parentNode.removeChild(highlight);
                        //console.log(`Removed highlight with id: ${highlight.id}`);
                    }
                });
                previousHighlights = []; // Reset after clearing

                // Wait for DOM to repaint
                requestAnimationFrame(() => {
                    // If there are active cues - apply new highlights
                    const activeCues = track.activeCues;
                    if (activeCues && activeCues.length > 0) {
                        Array.from(activeCues).forEach((cue) => {
                            let word = cue.text;
                            let wordKey = word.toLowerCase(); // Use lowercase for consistency

                            function findNextWord() {
                                // Iterate over text nodes starting from currentTextNodeIndex
                                for (; currentTextNodeIndex < textNodes.length; currentTextNodeIndex++) {
                                    let node = textNodes[currentTextNodeIndex];
                                    let text = node.nodeValue;
                                    let regex = new RegExp(`\\b${wordKey}\\b`, 'gi');
                                    regex.lastIndex = currentOffsetInNode;
                                    let match = regex.exec(text);
                                    if (match) {
                                        // Create range for the match
                                        const range = contents.document.createRange();
                                        range.setStart(node, match.index);
                                        range.setEnd(node, match.index + match[0].length);

                                        const rects = range.getClientRects();

                                        for (let rect of rects) {
                                            createHighlightOverlay(rect, contents);
                                        }

                                        // Update currentOffsetInNode
                                        currentOffsetInNode = match.index + match[0].length;

                                        // Return after highlighting
                                        return;
                                    }
                                    // Reset offset for the next node
                                    currentOffsetInNode = 0;
                                }
                                // If we reach here, word not found
                                //console.log(`Word "${word}" not found in content.`);
                            }

                            findNextWord();
                        });
                    }
                });
            });   
        }

        // Rough framework for annotations
        let lastSelection = "";
        var highlight = document.getElementById("highlight");

        // Listen for selection changes
        contents.document.addEventListener("selectionchange", () => {
            const selection = contents.document.getSelection();

            console.log(selection.toString())

            // Check if there's a valid selection with text
            if (selection && selection.toString().trim().length > 0) {
                lastSelection = selection;
            }
        });

        // Function to remove highlight
        function removeHighlight(event) {
            const highlight = event.target;

            // Ensure the clicked element is a highlight
            if (highlight.classList.contains("custom-highlight")) {
                const parent = highlight.parentNode;
                while (highlight.firstChild) {
                    parent.insertBefore(highlight.firstChild, highlight);
                }
                parent.removeChild(highlight);
            }

            event.stopPropagation(); // Prevent any unintended propagation
        }
    });
}

// loop to update user progress every 5 minutes in the database
const updateInterval = 300000
setTimeout(function() {
    setInterval(update_last_read_position, updateInterval)
},updateInterval)


// create a highlight overlay over word
function createHighlightOverlay(rect, contents) {
    const highlight = contents.document.createElement("div");
    highlight.id = `highlight-${highlightIndex}`;
    highlightIndex++;
    
    highlight.style.position = "absolute";
    // These two lines throw a lot of errors about how "contents.document.defaultView is null" but if I catch them or change them things dont work? 🤷
    highlight.style.left = `${rect.left + contents.document.defaultView.scrollX}px`;
    highlight.style.top = `${rect.top + contents.document.defaultView.scrollY}px`;
    //
    highlight.style.width = `${rect.width}px`;
    highlight.style.height = `${rect.height}px`;
    highlight.style.backgroundColor = "rgba(173, 216, 230, 0.5)"; // Light blue with transparency
    highlight.style.pointerEvents = "none"; // Allow click pass through
    highlight.style.zIndex = "9999"; // Ensure its on top

    contents.document.body.appendChild(highlight);

    previousHighlights.push(highlight);
}

function update_last_read_position(){

    const last_read_data = new FormData();
    last_read_data.append('csrfmiddlewaretoken', getCSRFToken());
    if (audio) {
        last_read_data.append('audio_location', audio.currentTime)
    } else {
        last_read_data.append('audio_location', '0');    
    }
    last_read_data.append('vtt_location', 1234);
    last_read_data.append('text_location', rendition ? rendition.currentLocation().start.cfi: null);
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
        if (locations){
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
                }).then( response => {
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
