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
rendition.display(ebookLocationCFI != 'None' ? ebookLocationCFI : undefined);


// When the book is ready, define navigation gui and buttons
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

// Hide Next/Prev if at beggining or end
rendition.on("relocated", function (location) {
    currentEOP = location.end.cfi;
    console.log('Rendition relocated. New EOP: ' + currentEOP.toString());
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
    var playerBar = document.getElementById("player-bar");
    var controlRow = document.getElementById("control-row");

    function collapse() {
        audioPlayer.style.display = "none";
        sleepTimer.style.display = "none";
        collapseAudio.style.display = "none";
        expandAudio.style.display = "block";
        playerBar.style.backgroundColor = "transparent"
        //playerBar.style.justifyContent = "flex-start"
    }

    function expand() {
        audioPlayer.style.display = "flex";
        sleepTimer.style.display = "flex";
        expandAudio.style.display = "none";
        collapseAudio.style.display = "block";
        playerBar.style.backgroundColor = "rgba(var(--background-color), 0.75)"
        //playerBar.style.justifyContent = "space-around"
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
    const progressContainer = document.getElementById('progress-container');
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

var book_window = undefined;
rendition.on('rendered', (rendition, iframe) => {
    console.log("lol, lmao");
    const trackElement = document.getElementById('textTrack');
    // This triggers loading the VTT file, hidden tells the audio element we won't be displaying the subs in the audio element. 
    trackElement.track.mode = "hidden";

    // Check if the track is already loaded
    if (trackElement.readyState === 2) { // 2 = LOADED
        processCues(trackElement.track, iframe);
    } else {
        // Listen for the 'load' event on the track element
        trackElement.addEventListener('load', () => {
            processCues(trackElement.track, iframe);
        });
    }
});


function processCues(textTrack, iframe) {
    if (textTrack && iframe) {
        console.log('WebVTT track loaded. Cues:', textTrack.cues.length);
        const targetDiv = iframe.document.querySelector('body');
        var cues = textTrack.cues;

        Array.from(cues).forEach((cue, index) => {
            cue.id = `cue-${index}`; // Add custom ID property
        });

        //console.log("ID of cue 100: " + cues[100].id)
        const paragraphs = Array.from(targetDiv.querySelectorAll('p'));

        //console.log(paragraphs.length);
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
            const parts = p.textContent.split(/[\s-\u2014]+/); // Splits on spaces, hyphens, and emdashes
            parts.forEach((part, partIndex) => {
                if (part) { // Ensures empty strings are not processed
                    wordEntries.push({
                        paraIndex,
                        partIndex,
                        original: part,
                        normalized: normalize(part)
                    });
                }
            });
        });


        //console.log(wordEntries.length);

        // Two-pointer alignment
        let cuePointer = vtt_location;
        let wordPointer = 0;
        const matches = new Map();

        //while (cuePointer < 800 && wordPointer < 700) {
        while ((cuePointer < wordEntries.length * 2) && wordPointer < wordEntries.length) {
            //console.log(normalize(cues[cuePointer].text));
            const cueText = normalize(cues[cuePointer].text);
            const wordEntry = wordEntries[wordPointer];
            //console.log(`       Cue: ${cuePointer}-${cueText} <-> Word: ${wordPointer}-${wordEntry.original}`);

            if (cueText === wordEntry.normalized) {
                // Match found
                matches.set(wordPointer, cuePointer);
                //console.log(`Match: Cue ${cuePointer} <-> Word ${wordPointer} (${wordEntry.original})`);

                // Move both pointers forward
                cuePointer++;
                wordPointer++;
            } else {
                cuePointer++;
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
                console.log(`Changing: ${activeCue.id}`);
                const span = targetDiv.querySelector(`#${activeCue.id}`);
                if (span) {
                    // Current CFI?
                    console.log(book.locations.percentageFromCfi(currentEOP) * 100);
                    var pageTurn = 0;
                    if (pageTurn > 1) {
                        book.package.metadata.direction === "rtl" ? rendition.prev() : rendition.next();
                    }
                    if (span.previousElementSibling){
                        span.previousElementSibling.classList.remove('active');
                    }
                    console.log("found span #:" + `${activeCue.id}`);
                    span.classList.add('active'); // Add a class for styling
                    old_word_highlights.push(span);
                }
            }
        }); 
    }    
}

async function compareCfiLocations(cfi1, cfi2) {
    await book.locations.generate(1600);
    const loc1 = book.locations.percentageFromCfi(cfi1);
    const loc2 = book.locations.percentageFromCfi(cfi2);
    console.log('loc1: ' + loc1 + 'loc2: ' + loc2);
    if (loc1 === -1 || loc2 === -1) {
        console.error('Locations not generated or CFIs not in the generated range');
        return -1;
    } else if (loc1 < loc2) {
        console.log('cfi1 is behind cfi2');
        return 0;
    } else if (loc1 > loc2) {
        console.log('cfi1 is ahead of cfi2');
        return 2;
    } else {
        console.log('Both CFIs refer to the same location');
        return 1;
    }
}

// loop to update user progress every 5 minutes in the database
const updateInterval = 300000
setTimeout(function() {
    setInterval(update_last_read_position, updateInterval)
},updateInterval)


function update_last_read_position(){

    const last_read_data = new FormData();
    last_read_data.append('csrfmiddlewaretoken', getCSRFToken());
    if (audio) {
        last_read_data.append('audio_location', audio.currentTime)
    } else {
        last_read_data.append('audio_location', '0');    
    }
    // TODO: Update to current cue
    last_read_data.append('vtt_location', 0);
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
