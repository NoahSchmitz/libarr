// epub.js code modeled partly around sample code from: https://futurepress.github.io/epub.js/examples/spreads.html
import { adjustPopupPlacement, getDeviceType, setSidebarState, getCSRFToken, closeModal, hideHeader, showHeader, debounce } from './utils.js';

// Player transient states
let playing = false;
let sleepTimerRunning = false;
let audioBarState = localStorage.getItem('audioBarState') ? localStorage.getItem('audioBarState') : "expanded";
let currentEOP = undefined;
let currentBOP = undefined;
let currentSpreadState = null;
let deviceType = getDeviceType();
let timeoutId = null;

// Loading Boolean Conditionals
let cuesProcessed = false;
let loadingComplete = false; // Medium agnostic
let firstPageLoad = true;

// ePub
let rendition = undefined;
let displayPromise;
const bookFilepath = document.getElementById('bookFilepath')?.content ?? null;
if (bookFilepath !== 'None') {
    console.log("Loading epub from:", bookFilepath);    
}
let book = bookFilepath !== 'None' ? ePub(bookFilepath) : undefined;
let epubPresent = (bookFilepath !== null && bookFilepath !== undefined && bookFilepath != "");
const totalWords = Number(document.getElementById('total-word-count')?.content ?? 0);

const minSpreadWidthInput = document.getElementById("minSpreadWidth");
const viewer = document.getElementById("viewer");
const divider = document.getElementById("divider");
const customEpubDefault = document.getElementById("custom-epub-default");

// For drift determination
let location = null;
let justResized = false;
let correcting = false;

let wakeLock = null; // The wake lock sentinel.

// Audio
const audio = document.getElementById("audio-player");
const audioFilepath = document.getElementById('audio-src-url')?.content ?? 'None';
let audioPresent = audio && audioFilepath && audioFilepath !== 'None'

// Synced Titles
let mapping = null;
const syncedTitle = epubPresent && audioPresent;
let currentHistoryCursor = null;
let pauseProgressUpdate = false;
let highlightCuesProccessing = false;

// Offline Mode Info
let offlineMode = false;
let offlineMetadata = null;
let offlineVTT = null;

let bookId = null;

async function startReader() {
    // If book_id present on pageload we are not offline
    if (!document.getElementById('book_id')) {
        offlineMode = true;
        // console.log("Offline Mode!!! Before picker");
        const files = await pickFile();
        if (files.length === 0) {
            console.log('User canceled');
            return;
        }
        // console.log('User picked:', files[0]);
        document.getElementById('loading').hidden = false;
        const loadedOffline = await offlineModeLoader(files[0]);
        // console.log(loadedOffline);
        if (!loadedOffline) {
            console.warn("Error loading local files!");
            showToast("Error loading local files!");
        }
    } else {
        console.log("Online Mode");
        // Wait for the mapping to finish completely
        // console.log("Fetching mapping...");
        mapping = await loadSyncMapping();
        // console.log("Mapping finished!", mappingData);

        // Set bookId BEFORE hydrateLocations uses it for API call
        bookId = document.getElementById('book_id')?.content ?? 0;
        console.log("BookId: ", bookId);

        await initSavedLocations();
    }

    // Re-set bookId for offline mode
    if (offlineMode) {
        bookId = document.getElementById('book_id')?.content ?? (offlineMetadata[0]?.bookId + '_' + offlineMetadata[0]?.title) ?? 0;
        console.log("BookId: ", bookId);
    }

    // Trigger Audio and Epub at the exact same time-wait for BOTH
    // console.log("Starting Audio and Epub loads...");
    const [audioResult, ebookResult] = await Promise.all([
        initAudio(),
        initEpub()
    ]).catch((error) => {
        // If EITHER the audio or the ebook triggers a reject(), this runs immediately
        console.error("Fatal error during initialization:", error);
        showToast("Failed to load media. Please refresh.");
    });

    try {
        let lastSessionLocation = getLastVisitedLocation();
        if (lastSessionLocation) {
            let lastLocation = lastSessionLocation[0];
            const parts = lastLocation.split(',');
            const lastPercent = parts.pop().trim();     // Plucks the last item
            const lastTimestamp = parts.pop().trim();   // Plucks the second to last item
            const lastSessionTimestamp = lastTimestamp;
            const lastCfi = parts.join(',').trim();        // Glues the rest back together for the CFI
            const lastSessionCFI = lastCfi;
            if (epubPresent && lastSessionCFI !== "") {
                console.log("Restoring previous EBOOK position: ", lastSessionCFI);
                restoreEpubPosition(lastSessionCFI);
            }

            if (audioPresent) {
                jumpToTime(lastTimestamp);
            }
        } else {
            // No local/synced history (fresh device, cleared cache, or a book
            // whose history sync failed). Seed the resume from the server's
            // last_read_position, which the player view renders into the page.
            restoreFromServerPosition();
        }
    } catch (error) {
        // This will now only catch synchronous errors (like split() failing on a null value)
        console.error("Synchronous setup error:", error);
    }

    if (syncedTitle) {
        if (audioBarState === "expanded") {
            showHeader();
        }
    }

    const settingsOverlay = document.getElementById("settings-overlay");
    if (settingsOverlay) {
        settingsOverlay.addEventListener('click', () => {
            closeModal();
            collapse();
        });        
    }

    // console.log("removing overlay");
    const loadingOverlay = document.getElementById("loading-overlay");
    loadingOverlay.style.display = 'none';

    const updateInterval = 30000
    if (epubPresent) {
        // console.log("fixing spread...");
        updateNavText();
        determineSpread();
        setInterval(updatePercentageProgress, updateInterval);
    }
    setInterval(calculateTimeRemaining, updateInterval);

    loadingComplete = true;
}

startReader();

function pickFile() {
  const input = document.getElementById('input');
  return new Promise(resolve => {
    input.addEventListener('change', () => {
      // resolves with a FileList (or you could grab input.files[0])
      resolve(input.files);
      closeModal();
      const loadingOverlay = document.getElementById("loading-overlay");
      loadingOverlay.style.display = 'block';
    }, { once: true });
  });
}

async function offlineModeLoader(file) {
    let posterImg = null;
    let audioTimestampToCFI = undefined;
    const poster = document.getElementById("player-bar-poster");
    
    if (!file) return false;
    try {
        if (file.name.substr(-5) === '.lbrr') {
            // 1. Read the uploaded ZIP as an ArrayBuffer.
            const buf = await file.arrayBuffer();

            // 2. Load it with JSZip.
            const zip = await JSZip.loadAsync(buf);           // ⇠ returns a JSZip instance :contentReference
            const extracted = [];

            // 3. Iterate over every file entry (skip folders).
            await Promise.all(
                Object.values(zip.files).map(async (entry) => {
                if (entry.dir) return;                         // ignore directory stubs
                const blob = await entry.async("blob");        // pull file data out
                extracted.push(new File([blob], entry.name));  // wrap as File
                })
            );

            // 4. Do something with the extracted files.
            // console.log("Extracted:", extracted);
            for (const f of extracted) {
                if (f.name.endsWith('.json') && f.name !== "metadata.json") {
                    mapping = f;
                } else if (f.name === "metadata.json") {
                    const textData = await f.text(); 
                    offlineMetadata = JSON.parse(textData); 
                    // console.log('offline metadata: ', offlineMetadata);
                } else if (f.name.endsWith('.epub')) {
                    epubPresent = true;
                    book = ePub(f);
                } else if (f.name.endsWith('.m4b')) {
                    audioPresent = true;
                    const audioUrl = URL.createObjectURL(f);
                    audio.src = audioUrl;
                } else if (f.name.endsWith('.vtt')) {
                    offlineVTT = URL.createObjectURL(f);
                } else if (f.name.endsWith('.webp')) {
                    const posterUrl = URL.createObjectURL(f);
                    poster.src = posterUrl;
                }
            }

        } else if (file.name.substr(-5) === '.epub') {
        // console.log("Settign ePub file...");
        epubPresent = true;
        book = ePub(file);
        document.getElementById('player-bar').style.display = 'none';
        } else if (file.name.substr(-4) === '.m4b') {
        // console.log("Making Audio URL");
        audioPresent = true;
        const audioUrl = await URL.createObjectURL(file);
        audio.src = audioUrl;
        document.getElementsByClassName('player-and-controls')[0].style.display = "none";
        document.getElementById('more-menu-controls').style.display = "flex";
        document.getElementById('player-bar-poster').style.display = "none";
        }
    } catch (error) {
        console.log(error);
        return false;
    }
    // console.log("Done Loading offline content...");
    return true;
}

async function initSavedLocations() {
    const success = await hydrateLocations();
    if (success) {
        return "Hydrated Previous Locations!";
    } else {
        console.warn("Could not sync with server; using local data.");
        return "Using local cache.";
    }
}

function initAudio() {
    // console.log("Initializing Audio...");
    return new Promise((resolve, reject) => {
        // If there is no audio, resolve immediately so we don't hold up the app
        if (!audioPresent) {
            resolve("No audio needed.");
            // console.log("No Audio present...");
            return; 
        }
        if (audioPresent) {
            // -----v Sleep Timer v----- 
            let timer;
            let fadeInterval;
            let secondsInterval;

            const timerInput = document.getElementById('sleep-timer-duration') ? document.getElementById('sleep-timer-duration') : undefined;
            timerInput.addEventListener('input', () => {
                const timerValue = document.getElementById('timer-value') ? document.getElementById('timer-value') : undefined;
                timerValue.textContent = timerInput.value + " min";
            });

            function clearPreviousTimer() {
                clearInterval(timer);
                clearInterval(fadeInterval);
                clearInterval(secondsInterval);
            }

            const sleepTimerButton = document.getElementById('sleep-timer-button') ? document.getElementById('sleep-timer-button') : undefined;
            sleepTimerButton.addEventListener('click', () => {
                sleepTimerRunning = true;
                if (!playing) {
                    playAudio();
                }
                const timerInput = document.getElementById('sleep-timer-duration') ? document.getElementById('sleep-timer-duration') : undefined;
                const minutes = parseInt(timerInput.value, 10);
                const milliseconds = minutes * 60 * 1000;

                clearPreviousTimer();

                showToast(`Sleep timer started for ${minutes} minutes.`);
                // console.log("starting timer");

                let secondsRemaining = minutes * 60;

                secondsInterval = setInterval(() => {
                    const timerValue = document.getElementById('timer-value') ? document.getElementById('timer-value') : undefined;
                    if (secondsRemaining <= 0) {
                        clearInterval(secondsInterval);
                        timerValue.textContent = "0:00";
                        return;
                    }

                    secondsRemaining--;

                    const mins = Math.floor(secondsRemaining / 60);
                    const secs = secondsRemaining % 60;
                    // pad single-digit seconds with a leading zero
                    const formatted = `${mins}:${secs.toString().padStart(2, "0")}`;

                    timerValue.textContent = formatted;
                }, 1000);

                timer = setTimeout(() => {
                    // console.log("Timer is up, fading...");
                    sleepTimerRunning = false;
                    fadeOutAudio();
                }, milliseconds);
            });
            // -----^ Sleep Timer ^----- 

            // ---Audio Playback---
            if (!offlineMode) {
                const audioSrcTag = document.getElementById('audio-src-url');
                if (audioSrcTag && audioSrcTag.content) {
                    audio.src = audioSrcTag.content;
                }
            }

            if (epubPresent) {
                // console.log("Audio has synced text...");
                let vttUrlPath = null; 
                if (offlineMode) {
                    // console.log(offlineVTT)
                    vttUrlPath = offlineVTT;
                } else {            
                    vttUrlPath = document.getElementById('vtt-src-url').content;    
                }
                // console.log("Offline Mode: ", offlineMode, " - VTT Path: ", vttUrlPath);
                const trackElement = document.createElement('track');
                trackElement.id = 'textTrack';
                trackElement.kind = 'subtitles';
                trackElement.label = 'English';
                trackElement.srclang = 'en';
                trackElement.default = true;
                trackElement.src = vttUrlPath;

                // 3) Append it to the audio element
                audio.appendChild(trackElement);
                // This triggers loading the VTT file, hidden tells the audio element we won't be displaying the subs in the audio element.
                if (trackElement) {
                    // console.log("found text track element");
                    trackElement.track.mode = "hidden";
                }
            }

            const scrubber = document.querySelector('.media-scrubber');

            function setCSSVar(name, pct) {
                scrubber.style.setProperty(name, pct.toFixed(2));
            }

            /* Played ----------------------------------------------------------------*/
            audio.addEventListener('timeupdate', () => {
                setCSSVar('--played', (audio.currentTime / audio.duration) * 100);
            });

            /* Buffered (RAM) --------------------------------------------------------*/
            audio.addEventListener('progress', () => {
                const buffered = audio.buffered;
                const len = buffered.length;
                if (!len || !isFinite(audio.duration) || audio.duration === 0) return;

                let end;
                try {
                    end = buffered.end(len - 1);
                } catch (e) {
                    // In the rare case it changed between reading length and calling end, bail out
                    return;
                }

                setCSSVar('--buffered', Math.max(0, Math.min(100, (end / audio.duration) * 100)));
            });

            /* Cached (offline) ------------------------------------------------------*/
            // window.addEventListener('audio-download-progress', e => {
            //     const { done, total } = e.detail;          // dispatched by downloadManager
            //     setCSSVar('--cached', (done / total) * 100);
            // });

            audio.onloadedmetadata = function () {
                const play = document.getElementById("play");
                const pause = document.getElementById("pause");

                play.addEventListener('click', async (e) => {
                    e.preventDefault();
                    playAudio();
                }, false);

                pause.addEventListener("click", function (e) {
                    e.preventDefault();
                    pauseAudio();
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
                // const collapseAudio = document.getElementById("collapse");
                // const expandAudio = document.getElementById("expand");
                const progressContainer = document.getElementById('progress-container');

                if (audioBarState === "collapsed" && epubPresent) {
                    collapse();
                }
                let moreMenuBtn = document.getElementById('more-menu');

                moreMenuBtn.addEventListener('click', function () {
                    if (moreMenuControls.style.display === "none" || moreMenuControls.style.display !== "flex") {
                        moreMenuControls.style.display = "flex";
                    } else {
                        moreMenuControls.style.display = "none";
                    }
                });
                // ------ Long Press Handling ------
                // Bind the "Start" events (Mouse down + Touch start)
                ['mousedown', 'touchstart'].forEach(eventType => {
                    moreMenuBtn.addEventListener(eventType, function(event){
                        // console.log("starting...");
                        startHold(event, toggleCarMode);
                    });
                });
                //  "Cancel" events (Mouse up/leave + Touch end/cancel)
                ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach(eventType => {
                    moreMenuBtn.addEventListener(eventType, function(event){
                        // console.log("canceling....");
                        cancelHold(event, timeoutId);
                    });
                });
                // Prevent the native right-click/long-press menu from appearing
                moreMenuBtn.addEventListener('contextmenu', function(event) {
                    event.preventDefault();
                });
                // ------^ Long Press Handling ^------

                // -----^ AUDIOBAR CONTROLS ^-----
                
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
                    // console.log("progress bar end tab clicked");
                    event.preventDefault(); // prevent selection start (browser action)

                    let currentEdge = progressBar.getBoundingClientRect().right;
                    // console.log("Right Edge at click: ", currentEdge);
                    // console.log("CLicked event x: ", event.clientX);

                    document.addEventListener('mousemove', onMouseMove);
                    document.addEventListener('mouseup', onMouseUp);

                    function onMouseMove(e) {
                        // console.log("progressbar drag, x:", e.clientX);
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
                        // console.log("end of seeking...");
                        updateLastReadPosition();
                        document.removeEventListener('mouseup', onMouseUp);
                        document.removeEventListener('mousemove', onMouseMove);
                    }

                };

                progressBar.ondragstart = function () {
                    return false;
                };


                const undoNavBtn = document.getElementById("undo-nav");
                // ------ Long Press Handling ------
                // The function to start the timer
                // Bind the "Start" events (Mouse down + Touch start)
                ['mousedown', 'touchstart'].forEach(eventType => {
                    undoNavBtn.addEventListener(eventType, function(event){
                        startHold(event,showPreviousLocationModal);
                    });
                });

                //  "Cancel" events (Mouse up/leave + Touch end/cancel)
                ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach(eventType => {
                    undoNavBtn.addEventListener(eventType, function(event){
                        cancelHold(event, timeoutId);
                    });
                });
                // Prevent the native right-click/long-press menu from appearing
                undoNavBtn.addEventListener('contextmenu', function(event) {
                    event.preventDefault();
                });
                // ------^ Long Press Handling ^------
                undoNavBtn.addEventListener('click', undoNavigation);
                function updateAudioProgressAndBar(e) {
                    console.log("updating bar");
                    const rect = progressContainer.getBoundingClientRect();
                    const clickX = e.clientX - rect.left; // X position of the click relative to the progress bar
                    const progressBarWidth = rect.width; // Total width of the progress bar
                    console.log("seeking to: " + formatTime(clickX / progressBarWidth * audio.duration) + ", " + (clickX / progressBarWidth) * 100 + "%");
                    const currentTime = audio.currentTime;
                    const seekTime = clickX / progressBarWidth * audio.duration; // Calculate the seek time

                    console.log(formatTime(audio.currentTime))
                    // Ensure the seek time is within valid bounds
                    // audio.currentTime = seekTime;//Math.max(0, Math.min(seekTime, audio.duration));
                    jumpToTime(Math.max(0, Math.min(seekTime, audio.duration)));
                    console.log(formatTime(audio.currentTime))
                    if (epubPresent) {
                        console.log("Ebook present on audio update");
                        const trackElement = document.getElementById('textTrack');
                        if (trackElement) {
                            console.log("track present");
                            let ebookPos = CfiFromTimestamp(trackElement.track, audio.currentTime);
                            console.log(ebookPos);
                            rendition.display(ebookPos);
                        }
                    }
                    updatePercentageProgress();
                    calculateTimeRemaining();
                }

                // Update progress bar and time displays
                function updateProgress() {
                    const progress = (audio.currentTime / audio.duration) * 100;
                    progressBar.style.width = `${progress}%`;
                    currentTimeDisplay.textContent = formatTime(audio.currentTime);
                }

                document.addEventListener('keyup', event => {
                    if (event.code === 'Space') {
                        // console.log('Space pressed');
                        if (playing) {
                            pauseAudio();
                        } else {
                            playAudio();
                        }
                    }
                });

            }
            // console.log("onloadedmetadata done...");
            // -- MEDIA SESSION API CONFIG ---
            if ('mediaSession' in navigator) {
                let title = document.querySelector('title').textContent;
                let author = document.getElementById('author')?.content;
                if (offlineMode) {
                    title = offlineMetadata[0]?.title;
                    author = offlineMetadata[0]?.author
                }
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
                    playAudio();
                    navigator.mediaSession.playbackState = "playing";
                });
                navigator.mediaSession.setActionHandler('pause', () => {
                    pauseAudio();
                    navigator.mediaSession.playbackState = "paused";
                });
                navigator.mediaSession.setActionHandler('stop', () => {
                    pauseAudio();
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
                        jumpToTime(details.seekTime);
                    }
                });

                function updateState() {
                    navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
                }
                audio.addEventListener('play', updateState);
                audio.addEventListener('pause', updateState);
            }
            // -- END MEDIA SESSION API CONFIG ---
            // console.log("Done w media session setup...");
            audio.addEventListener('canplaythrough', () => {
                // console.log('Enough buffered to play through without interruption');
                resolve("Audio is ready!");
            });
            audio.addEventListener('error', (e) => {
                console.error('Audio failed to load', e.error);
                reject(e); // If it breaks, tell the Promise it failed
            });
            audio.addEventListener('stalled', () => {
                console.warn('Network stalled; buffering...');
            });


            audio.load();
        }
    });
}

function initEpub() {
    console.log("Initializing Text...");
    return new Promise((resolve, reject) => {
        // If there is no epub, resolve immediately
        if (!epubPresent) {
            // console.log("No Text...");
            resolve("No epub needed.");
            // TODO: ENSURE EXPANDED
            let poster = document.getElementById("player-bar-poster");
            if (poster) {
                poster.style.transform = "translate(0,0)";
            }
            return;
        }
        // If there IS epub...
        else {
            const time_remaining_on_pageload = document.getElementById("prev_time_remaining")?.content;
            if (time_remaining_on_pageload && time_remaining_on_pageload != "-1" && time_remaining_on_pageload != "None") {
                formatTimeRemaining(time_remaining_on_pageload)
            }
            // console.log("Document loaded, setting up event listeners...");
            document.getElementsByTagName("body")[0].addEventListener("click", (e) => {
                //console.log("Clicked on body: ", e.target);
                // Hide the popup if it is currently displayed
                if (!document.getElementById("textPopup").contains(e.target) && !e.target.classList.contains("dict-link")) {
                    //console.log("hiding popup...");
                    hidePopup();
                }
            });

            // When the book is ready, setup, display, and define navigation gui and buttons
            book.ready.then(() => {
                async function fetchOrGenerateLocations(bookId) {
                    var locations = undefined
                    // Make the GET request
                    fetch(`/locations/${bookId}/`, {
                        method: 'GET',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-CSRFToken': getCSRFToken()
                        },
                    }).then(response => {
                        if (!response.ok) {
                            throw new Error('Network response was not ok');
                        } else if (response.status == 204) {
                            return;
                        } else if (response.status == 200) {
                            return response.json();  // Parse the JSON response
                        }
                    }).then(data => {
                        locations = data;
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
                    }).catch(error => {
                            console.error('Error fetching or sending locations:', error);
                    });

                }
                if (!offlineMode) {
                    fetchOrGenerateLocations(bookId);   
                }

                const flowSelect = document.getElementById("flow");
                const layoutSelect = document.getElementById("layout");
                const spreadSelect = document.getElementById("spread");
                // console.log("Spread: ", spreadSelect.value, " - Layout: ", layoutSelect.value, " - Flow: ", flowSelect.value);
                // Render book to veiwer div
                //console.log("spine length ➞", book.spine.spineItems.length);
                //console.log("spine hrefs  ➞", book.spine.spineItems.map(i => i.href));
                // console.log("saved ➞", saved, typeof saved);
                rendition = book.renderTo("viewer", {
                    width: "100%",
                    height: "100%",
                    flow: flowSelect.value ? flowSelect.value : "paginated",
                    contained: true, // Potential fix for final page of chapter being skipped?
                    // https://github.com/futurepress/epub.js/issues/862
                    // layout: layoutSelect.value ? layoutSelect.value : "reflowable",
                });

                function turnPage(direction) {
                    if (direction === "next") {
                        book.package.metadata.direction === "rtl" ? rendition.prev() : rendition.next();
                    }
                    if (direction === "prev") {
                        book.package.metadata.direction === "rtl" ? rendition.next() : rendition.prev();
                    }
                }

                let theme_list = "Classic-Light, Modern-Light, Modern-Dark, Classic-Dark, Urban-Fog, Paper-White, Void-Luminescence, Ocean-Depths, \
                            Emerald-Canopy, Twilight-Bloom, Frosted-Horizon, Sunset-Marina, Skyline-Mist, Velvet-Dusk, Meadow-Breeze, Golden-Ember, \
                            Seafoam-Serenity, Desert-Mirage, Golden-Harvest, Stormy-Harbor, Charcoal-Ember, Sunlit-Blush, Autumn-Fog".split(", ");
                theme_list.forEach(theme => {
                    rendition.themes.register(theme, "/static/css/injected.css");
                });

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

                if (!offlineMode) {
                    // Attach to Done/Save button
                    document.getElementById("donewsettings").addEventListener('click', async () => {
                        closeModal();
                        collapse();
                        const payload = collectDisplaySettings();
                        const csrfToken = document.querySelector('[name=csrfmiddlewaretoken]').value;
                        // console.log(bookId)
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
                }

                let settingsBtn = document.getElementById("ebook-settings-btn");
                let modal = document.getElementById("modal");
                const settingsOverlay = document.getElementById("settings-overlay");
                settingsBtn.addEventListener("click", function (params) {
                    settingsOverlay.style.display = 'block';
                    modal.style.display = 'flex';
                });

                const textSearchResults = document.getElementById("search-results");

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
                                console.log("Displaying search result at: ", result.cfi);
                                rendition.display(result.cfi);
                                closeModal();
                                collapse();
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
                    turnPage("next");
                    e.preventDefault();
                }, false);
                prev.addEventListener("click", function (e) {
                    turnPage("prev");
                    e.preventDefault();
                }, false);
                var keyListener = function (e) {
                    if (!openModal()) {
                        // Left Key
                        if ((e.keyCode || e.which) == 37) {
                            if (!playing) {
                                turnPage("prev");
                            }
                        }
                        // Right Key
                        if ((e.keyCode || e.which) == 39) {
                            if (!playing) {
                                turnPage("next");
                            }
                        }
                        if (e.key == " " || e.code == "Space" || e.keyCode == 32) {
                            if (audioPresent) {
                                if (playing) {
                                    pauseAudio();
                                } else {
                                    playAudio();
                                }
                            }
                        }
                    }
                };


                if (rendition != undefined) {
                    rendition.hooks.content.register(function (contents) {

                        // This prevents mobile pop-up menus
                        document.querySelector('iframe').contentWindow.document.oncontextmenu = function (event) {
                            event.preventDefault();
                            return false;
                        };
                        // Adapted from example here: https://github.com/futurepress/epub.js/wiki/Tips-and-Tricks-%28v0.3%29
                        const el = contents.document.documentElement;
                        if (el) {
                            let ebookBackgrounds = Array.from(contents.document.getElementsByClassName("x-ebookmaker"));
                            ebookBackgrounds.forEach(background => {
                                background.style.backgroundColor = "transparent";
                            });

                            //Enable swipe gesture to flip a page
                            const HORIZONTAL_FRACTION = 0.002;   // ≥ 0.05 % of element width counts as a swipe
                            const MAX_OFF_AXIS_FRACTION = 0.07; // ≤ 7% of element height (rejects diagonal)
                            let start;
                            let end;

                            el.addEventListener('touchstart', (event) => {
                                start = event.changedTouches[0];
                                // console.log('Touch Event Start');
                            });
                            el.addEventListener('touchend', (event) => {
                                // console.log("Audio? ", audio, ", playing? ", playing);
                                // If no audio element, or audio is not playing, disable swiping
                                if (!audio || !playing) {
                                    // console.log('Touch Event End');
                                    end = event.changedTouches[0];
                                    const bound = el.getBoundingClientRect();
                                    const hr = (end.screenX - start.screenX) / bound.width;
                                    const vr = Math.abs((end.screenY - start.screenY) / bound.height);
                                    // console.log(`hr: ${hr}, vr: ${vr}`);
                                    // a horizontal delta larger than .002 with less than .07 vertical delta
                                    if (hr > HORIZONTAL_FRACTION && vr < MAX_OFF_AXIS_FRACTION) return turnPage("prev");
                                    if (hr < -HORIZONTAL_FRACTION && vr < MAX_OFF_AXIS_FRACTION) return turnPage("next");
                                }
                            });
                        }
                    });
                }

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
                        if (document.getElementById("navigation").style.display === "flex") {
                            hideHeader();
                            collapse();
                        } else {
                            if (selection.isCollapsed) {
                                showHeader();
                                expand();
                            }
                        }
                    }
                });

                const bookmarkButton = document.getElementById("bookmark-page");
                const notBookmarked = document.getElementById("not-bookmarked");
                const isBookmarked = document.getElementById('is-bookmarked');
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

                rendition.on('relocated', () => {
                    // console.log('RELOCATED: ', rendition.currentLocation().start.cfi);
                    if ( firstPageLoad ) {
                        firstPageLoad = false;
                        console.log("First Page Load, Refreshing...");
                        refreshViewer();
                        // console.log("Fixing location post refresh: ", saved);
                        justResized = false;
                    } else {
                        // https://github.com/johnfactotum/epubjs-tips
                        // Acount for drift
                        if (!justResized) {
                            if (!correcting) {
                                // console.log('real relocation');
                                location = rendition.currentLocation().start.cfi;
                            } else {
                                // console.log('corrected');
                                correcting = false;
                            }
                        } else {
                            justResized = false;
                            correcting = true;
                            if (location != 0){
                                // console.log('correcting, displaying: ', location);
                                rendition.display(location);
                            } else {
                                // console.log("Location was 0");
                            }
                        }
                    }
                    // Hide Next/Prev if at beggining or end
                    var toc = document.getElementById("toc");
                    toc.selectedIndex = 0;
                    currentEOP = rendition.location.end.cfi;
                    currentBOP = rendition.location.start.cfi;
                    // console.log('New EOP: ' + currentEOP.toString());
                    // console.log('New BOP: ' + currentBOP.toString());

                    if (!playing && audioPresent && currentBOP != undefined) {
                        playAudioAtCfi(currentBOP);
                    }

                    var next = book.package.metadata.direction === "rtl" ? document.getElementById("prev") : document.getElementById("next");
                    var prev = book.package.metadata.direction === "rtl" ? document.getElementById("next") : document.getElementById("prev");

                    if (rendition.location.atEnd) {
                        next.style.visibility = "hidden";
                    } else {
                        next.style.visibility = "visible";
                    }

                    if (rendition.location.atStart) {
                        prev.style.visibility = "hidden";
                    } else {
                        prev.style.visibility = "visible";
                    }

                    let currentPageIsBookmark = false;
                    const currentLocation = rendition ? rendition.currentLocation() : null;
                    const listItems = document.getElementById('annotations-list').children;
                    if (currentLocation && currentLocation.start && currentLocation.end) {
                        const startCfi = currentLocation.start.cfi;
                        const endCfi = currentLocation.end.cfi;
                        // Loop over the <li> elements
                        Array.from(listItems).forEach(function (li) {
                            // Get the value from the data-value attribute
                            const link = li.querySelector('.bookmarkOrHighlightLink');
                            const cfi = link ? link.dataset.cfi : null;
                            let epub_location = new ePub.CFI();
                            if (cfi) {
                                // Check if the text content starts with "B-"
                                if (link.textContent.trim().startsWith("B-")) {
                                    // THIS LOGIC SEEMS WRONG. And yet, inverting it does the opposite of the desired effect? 
                                    // There may be something flipped elsewhere?
                                    let after_page_start = epub_location.compare(cfi, startCfi);
                                    let before_page_end = epub_location.compare(endCfi, cfi);
                                    if (after_page_start && before_page_end) {
                                    } else {
                                        currentPageIsBookmark = true;
                                    }
                                }
                            }
                        });
                    }
                    // console.log("Current Page Bookmarked? ", currentPageIsBookmark);
                    if (currentPageIsBookmark) {
                        pageIsBookmarked();
                    } else {
                        // pageIsNotBookmarked();
                        // The fact this is being triggered unexpectedly is not good.
                        // perhaps the above logic is broken? But I don't see undesired behaviour?
                        // IDK, will revisit this.
                        notBookmarked.style.display = "block";
                        isBookmarked.style.display = "none";
                    }

                    if (!firstPageLoad && rendition.currentLocation().start != undefined && !offlineMode) {
                        try {
                            updateLastReadPosition();
                        } catch (error) {
                            console.log("Error saving progress on page turn: " + error);
                        }
                    }
                });

                rendition.on("selected", function (cfiRange, contents, e) {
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
                            //console.log(left, right, top, bottom);

                            showPopup(left, top, selectedText, cfiRange);
                        }
                    }, 10);
                });

                document.addEventListener("visibilitychange", () => {
                    if (document.visibilityState === "hidden") {
                        calculateTimeRemaining();
                        // console.log("Visibility change...");
                        updateLastReadPosition();
                        updatePercentageProgress();
                        flushHistorySync();
                    }
                });

                // Fallback handler – in case visibilitychange isn’t supported or doesn’t fire
                window.addEventListener("pagehide", () => {
                    calculateTimeRemaining();
                    // console.log("Page hidden...");
                    updateLastReadPosition();
                    updatePercentageProgress();
                    flushHistorySync();
                });

                // https://github.com/johnfactotum/epubjs-tips
                const redrawAnnotations = () =>
                    rendition.views().forEach(view => view.pane ? view.pane.render() : null)

                rendition.on('rendered', redrawAnnotations);

                // END RENDITION HANDLERS
                displayPromise = rendition.display();

                displayPromise.then(() => {
                    // now the book is rendered, so apply fonts, etc
                    const spreadSelect = document.getElementById("spread");
                    const flowSelect = document.getElementById("flow");
                    const layoutSelect = document.getElementById("layout");
                    const minSpreadWidthInput = document.getElementById("minSpreadWidth");

                    // Layout selection
                    function setLayout(layoutStyle) {
                        try {
                            // console.log(layoutStyle)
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
                    const directionSelect = document.getElementById("direction");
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
                        // console.log("Setting font size to: ", value);
                        fontSize.addEventListener("input", function () {
                            let value = Math.trunc(fontSize.value) + '%';
                            rendition.themes.fontSize(value);
                            // console.log("Setting font size to: ", value);
                            fontValue.value = Math.trunc(fontSize.value);
                        });
                    }

                    let fontSelect = document.getElementById('font-fam');
                    if (fontSelect) {
                        rendition.themes.font(fontSelect.value);
                        fontSelect.addEventListener('change', function () {
                            // console.log("changing font!");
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
                            // console.log("Rendition destroyed.");
                        }
                        if (book) {
                            await book.destroy(); // Clean up the book instance
                            // console.log("Book destroyed.");
                        }

                        // Clear the container
                        const container = document.getElementById("viewer");
                        if (container) {
                            container.innerHTML = "";
                            // console.log("Viewer container cleared.");
                        }
                    } catch (error) {
                        console.error("Error while unloading the book:", error);
                    }
                }

            }).then(() => {
                // One the navigation is loaded, make TOC/Annotations
                book.loaded.navigation.then(function (toc) {
                    // console.log("Making TOC...");
                    var select = document.getElementById("toc");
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

                    select.appendChild(docfrag);

                    select.onchange = function () {
                        var index = select.selectedIndex;
                        var url = select.options[index].getAttribute("ref");
                        if (url) {
                            console.log("Displaying TOC Selection: ", url);
                            jumpToCFI(url)
                        }
                        return false;
                    };

                    const listItems = document.getElementById('annotations-list').children;
                    // Loop over the <li> elements
                    Array.from(listItems).forEach(function (li) {
                        // Get the value from the data-value attribute
                        const link = li.querySelector('.bookmarkOrHighlightLink');
                        const cfi = link ? link.dataset.cfi : null;
                        let epub_location = new ePub.CFI();

                        if (cfi) {
                            // Check if the text content starts with "H-"
                            if (link.textContent.trim().startsWith("H-")) {
                                rendition.annotations.highlight(cfi, {}, function (e) {
                                    //console.log("Re-highlighted", e.target);
                                    showPopup(e.target.getBoundingClientRect().left, e.target.getBoundingClientRect().top, "clickedhighlight", cfi);
                                    hideHeader();
                                    collapse();
                                });
                            }
                        }
                    });

                    const bookmarksModalButton = document.getElementById("bookmarks-button");
                    const bookmarksModal = document.getElementById("bookmarks-modal");
                    const settingsOverlay = document.getElementById("settings-overlay")
                    
                    bookmarksModalButton.addEventListener("click", function (e) {
                        bookmarksModal.style.display = "flex";
                        settingsOverlay.style.display = 'block';
                    });

                    // Prevent the native right-click/long-press menu from appearing
                    bookmarksModalButton.addEventListener('contextmenu', function(event) {
                        event.preventDefault();
                    });

                    let bookmarksAndHighlights = document.querySelectorAll('.bookmarkOrHighlightLink');
                    for (const link of bookmarksAndHighlights) {
                        link.addEventListener("click", handleLinkClick);
                    }

                    let annotationsRemoveButtons = document.querySelectorAll('.bookmarks-toggle');
                    for (const span of annotationsRemoveButtons) {
                        span.addEventListener("click", () => {
                            removeThisAnnotation(span);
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

                    let readingHistory = document.getElementById("history-button")
                    readingHistory.addEventListener('click', showPreviousLocationModal);
                });

                const currentTheme = localStorage.getItem('theme') ? localStorage.getItem('theme') : "Modern-Light";
                // Now that the view manager exists, these methods work:
                const custom_epub_default = document.getElementById('custom-epub-default')?.content;
                if (custom_epub_default) {
                    if (custom_epub_default === 'True') {
                        //console.log("Custom epub default set, using custom theme.");
                        if (currentTheme) {
                            rendition.themes.select(currentTheme.replace(' ', '-'));
                        }
                        document.getElementById("viewer").style.backgroundColor = "rgba(var(--background-color), 1)";;
                        document.getElementById("viewer").style.backgroundImage = "none";
                        const controlRow = document.getElementById("control-row");
                        if (controlRow) {
                            controlRow.style.backgroundImage = "none";
                        }
                    } else {
                        //console.log("Custom epub default not set, using default theme.");
                        rendition.themes.default({
                            "body": {
                                "background": "none",
                                "background-color": "transparent"
                            },
                            ".x-ebookmaker": {
                                "background": "none",
                                "background-color": "transparent"
                            },
                        });
                        rendition.themes.override('background-color', 'transparent', true);
                    }
                }
                rendition.themes.fontSize("100%");

                const fullscreen = document.getElementById("fullscreen");
                // Attach event listener to the button
                if (fullscreen) {
                    fullscreen.addEventListener("click", toggleFullscreen);
                }

                async function toggleFullscreen() {
                    if (document.fullscreenElement) {
                        document.exitFullscreen();
                        wakeLock.release();
                        wakeLock = null;
                        setTimeout(() => {
                            refreshViewer();
                        }, 200);
                    } else {
                        document.documentElement.requestFullscreen();
                        try {
                            wakeLock = await navigator.wakeLock.request("screen");
                        } catch (err) {
                            // the wake lock request fails - usually system related, such being low on battery
                            console.log(`${err.name}, ${err.message}`);
                        }
                        setTimeout(() => {
                            refreshViewer();
                        }, 100);
                    }
                }

                // A debounced version of function that waits 300ms after user stops resizing
                const debouncedRefreshViewer = debounce(refreshViewer, 300);
                window.addEventListener("resize", debouncedRefreshViewer);
                // Greatly reduces crashing from edge cases resizeing, kinda annnoying tho.
                // window.addEventListener("resize", () => {
                //     if (playing) {
                //         pauseAudio();
                //     }
                // });
                if (rendition && rendition != undefined && !cuesProcessed && document.getElementById('textTrack')) {
                    try {
                        const loadingOverlay = document.getElementById("loading-overlay");
                        const trackElement = document.getElementById('textTrack');
                        console.log("Rendition loaded, awaiting audio/vtt");
                        // Check if the track is already loaded
                        if (trackElement && trackElement.readyState === 2) { // 2 = LOADED
                            // console.log("Track Already Loaded!");
                            processCues(trackElement.track, rendition);
                        } else if (trackElement && trackElement.readyState === 3) {
                            loadingOverlay.style.display = 'none';
                            showToast("Syncing failed to load...");
                            console.log("VTT failed to load...");
                        } else if (trackElement) {
                            console.log("Awaiting VTT load event...");
                            // Listen for the 'load' event on the track element
                            trackElement.addEventListener('load', () => {
                                console.log("waiting for the track...");
                                processCues(trackElement.track, rendition);
                            });
                        }
                    } catch (error) {
                        console.log("Error with cue loading! ", error);
                        const minutes = .5;
                        const milliseconds = minutes * 60 * 1000;
                        setTimeout(() => {
                            processCues(trackElement.track, rendition);
                        }, milliseconds);
                    }
                } else {
                    if (document.getElementById('textTrack')) {
                        console.warn("Annotations module not available yet.");   
                    }
                }
            }).then(() => {
                resolve("Ebook is ready!");
            }).catch((error) => {
                console.error("Ebook failed to load:", error);
                reject(error);
            });
        }
    });
}

async function loadSyncMapping() {
    // If not a synced title, resolve immediately with null
    if (!syncedTitle) {
        return null; 
    }
    try {
        // Fetch the mapping
        const mapping = await fetchAudioMapping(audioFilepath.split('.m4b')[0] + '.json');
        return mapping;
    } catch (error) {
        console.warn("Sync mapping failed to load. Continuing without sync.", error);
        return null; // Graceful degradation
    }
}

async function hydrateLocations() {
    // console.log("Restoring Previous Locations...");
    // In Online Mode, the bookId will always be present at pageload via element.
    const onlineBookId = document.getElementById('book_id')?.content;
    const localDataString = localStorage.getItem('previousLocations_' + onlineBookId);
    
    const localLocationsArray = localDataString ? JSON.parse(localDataString) : [];
    const localMap = new Map(localLocationsArray);
    const localMostRecent = getMostRecent(localMap);
    const localNewestTime = localMostRecent ? localMostRecent[1] : ""; 

    try {
        const response = await fetch(`/api/locations/${bookId}/`);
        const data = await response.json();

        if (data.status === 'success') {
            const serverMap = new Map(data.locations);
            const serverMostRecent = getMostRecent(serverMap);
            const serverNewestTime = serverMostRecent ? serverMostRecent[1] : "";

            const serverNewer = serverNewestTime !== "" &&
                (localNewestTime === "" ||
                 compareLocationTimes(serverNewestTime, localNewestTime) > 0);
            const localNewer = !serverNewer && localNewestTime !== "" &&
                (serverNewestTime === "" ||
                 compareLocationTimes(localNewestTime, serverNewestTime) > 0);
            if (serverNewer) {
                console.log("Server data is newer. Hydrating local storage.");
                localStorage.setItem('previousLocations_' + bookId, JSON.stringify(data.locations));
            } else if (localNewer) {
                console.log("Local offline data is newer.");
            } else {
                console.log("Data is already perfectly in sync.");
            }
            return true; // Success!
        }
        return false; // Server returned error status
    } catch (error) {
        console.error("Hydration failed:", error);
        return false; // Network or parsing error
    }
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

// Loosley based around/inspired by: https://intity.github.io/epub-js/examples/layout.html
function determineSpread() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const minSpreadWidth = parseInt(minSpreadWidthInput.value, 10) || 0;
    const isCustomEpub = customEpubDefault?.content === "True" || false;

    // Should we show the spread? Show spread IF it is landscape OR if portrait is wider than the minimum setting
    const isLandscape = width > height;
    const shouldShowSpread = isLandscape || (width >= minSpreadWidth);

    const targetSpreadState = shouldShowSpread ? "auto" : "none";
    // console.log("Width:     ", width, ", Height: ", height);
    // console.log("MinSpread: ", minSpreadWidth);
    // console.log("Landscape: ", isLandscape);
    // console.log("Spread: ", shouldShowSpread);

    // Only trigger Epub.js if the state actually changes
    if (currentSpreadState !== targetSpreadState && rendition) {
        rendition.spread(targetSpreadState, 0);
        currentSpreadState = targetSpreadState;
    }

    // Apply CSS updates
    if (shouldShowSpread) {
        divider.style.display = "block";
        viewer.style.backgroundImage = isCustomEpub ? "none" : "var(--background-split-page)";
    } else {
        divider.style.display = "none";
        viewer.style.backgroundImage = "none";
    }
}

function updateNavText() {
    // console.log("FIXING...");
    const tocSelect = document.getElementById('toc');
    const bkmrkBtn = document.getElementById('bookmarks-button');
    const historyBtn = document.getElementById('history-button');
    deviceType = getDeviceType();
    if (deviceType === 'phone') {
        if (tocSelect) {
            tocSelect.options[0].innerText = 'TOC';
        }
        
        if (bkmrkBtn) {
            bkmrkBtn.innerText = 'Bookmarks';
        }
        
        if (historyBtn) {
            historyBtn.innerText = 'History';
        }
    } else {
        if (tocSelect) {
            if (tocSelect.options.length > 0) {
                tocSelect.options[0].innerText = 'Table Of Contents';   
            }
        }
        
        if (bkmrkBtn) {
            bkmrkBtn.innerText = 'Bookmarks & Highlights';
        }
        
        if (historyBtn) {
            historyBtn.innerText = 'Reading History';
        }
    }
}

function refreshViewer() {
    // console.log("Refreshing " + getDeviceType() + " viewer...");
    // console.log("Audiobar state: ", audioBarState);
    try {
        const currentDeviceType = getDeviceType();
        if (currentDeviceType !== deviceType) {
            updateNavText();
            deviceType = currentDeviceType; 
        }
        if (rendition) {
            try {
                rendition.resize("100%", "100%");
            } catch (error) {
                console.error("Renderer resize failed:", error);
            }
        }

        determineSpread();
        // console.log("Just Resized!!!");
        justResized = true; 
    } catch (error) {
        console.error("Viewer refresh failed:", error);
    }
}

function playAudio() {
    const play = document.getElementById("play");
    const pause = document.getElementById("pause");
    play.style.display = "none";
    pause.style.display = "block";
    playing = true;
    audio.play().catch(err => console.error('play() failed', err))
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
}

function pauseAudio() {
    const play = document.getElementById("play");
    const pause = document.getElementById("pause");
    audio.pause();
    pause.style.display = "none";
    play.style.display = "block";
    // console.log("Pausing...");
    updateLastReadPosition();
    const timerInput = document.getElementById('sleep-timer-duration') ? document.getElementById('sleep-timer-duration') : undefined;
    const timerValue = document.getElementById('timer-value') ? document.getElementById('timer-value') : undefined;
    timerValue.textContent = timerInput.value + " min";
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

// -----v AUDIOBAR CONTROLS v-----
function setAudioBarState(collapsedBar) {
    localStorage.setItem("audioBarState", collapsedBar);
    audioBarState = collapsedBar;
}

function collapse() {
    if (!document.getElementById("player-bar")) {
        return;
    }
    const progressBackgroundWrapper = document.getElementById("progress-background-wrapper");
    const barDropShadow             = document.getElementById('bar-drop-shadow');
    const poster                    = document.getElementById("player-bar-poster");
    const playerCenter              = document.getElementById("player-center");
    const moreMenuBtn               = document.getElementById("more-menu");
    const moreMenuControls          = document.getElementById('more-menu-controls');
    const undoNav                   = document.getElementById('undo-nav');

    barDropShadow.style.backdropFilter = "blur(0px)";
    barDropShadow.style.backgroundColor = "transparent";
    moreMenuControls.style.display = "none";
    undoNav.style.display = "none";
    progressBackgroundWrapper.style.display = "none";
    // collapseAudio.style.display = "none";
    playerCenter.style.display = "none";
    moreMenuBtn.style.display = "none";
    // expandAudio.style.display = "block";
    barDropShadow.style.boxShadow = "unset";
    poster.style.display = "none";
    setAudioBarState("collapsed");
    // console.log("Collapsing audiobar and refreshing...");
    // if (epubPresent) {
    //     refreshViewer();   
    // }
}

function expand() {
    if (!document.getElementById("player-bar")) {
        return;
    }
    const progressBackgroundWrapper = document.getElementById("progress-background-wrapper");
    const barDropShadow             = document.getElementById('bar-drop-shadow');
    const poster                    = document.getElementById("player-bar-poster");
    const playerCenter              = document.getElementById("player-center");
    const moreMenuBtn               = document.getElementById("more-menu");
    const undoNav                   = document.getElementById('undo-nav');

    // console.log("Expanding auidiobar...");
    // expandAudio.style.display = "none";
    // collapseAudio.style.display = "block";
    progressBackgroundWrapper.style.display = "flex";
    playerCenter.style.display = "flex";
    moreMenuBtn.style.display = "block";
    undoNav.style.display = "block";
    poster.style.display = "block";
    barDropShadow.style.backgroundColor = "rgba(var(--background-color), 0.4)";
    barDropShadow.style.backdropFilter = "blur(5px)";
    barDropShadow.style.boxShadow = "var(--custom-drop-shadow)";
    // console.log("Setting state...");
    setAudioBarState("expanded");
    // console.log("expanding audiobar and refreshing...");
    // if (epubPresent) {
    //     refreshViewer();   
    // }
}

// ------v PROGRESS TRACKING v------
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

function getPercentageProgress(audio_player, rendition) {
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
// Update Audio timestamp on backend
function updateAudioProgress() {
    const audioProgressOnPageLoad = Number(document.getElementById("audio_location")?.content) ?? 0;
    const timestampActual = audio ? audio.currentTime : 0;
    let timestampOrEquiv = timestampActual;
    let audioTimestampToCFI = undefined;
    return timestampActual
}

function updateEpubProgress() {
    let currentEpubCFI = null;
    try {
        const epubLoc = rendition ? rendition.currentLocation().start.cfi : null;
        currentEpubCFI = epubLoc;
    } catch (error) {
        console.log("Error retrieving cfi: ", error);
    }
    return currentEpubCFI;
}

function addToLocalHistoryItem(localHistoryItem, toAppend) {
    if (localHistoryItem === null) {
        return toAppend;
    } else {
        return localHistoryItem + ", " + toAppend;
    }
}

function getNextOlderLocation(locationsMap) {
    if (!locationsMap || locationsMap.size === 0) return null;

    // Convert and sort newest-to-oldest (compared as instants, not strings)
    const sortedEntries = Array.from(locationsMap.entries()).sort((a, b) => {
        return compareLocationTimes(b[1], a[1]);
    });
    // If no cursor yet, start at the absolute newest
    if (!currentHistoryCursor) {
        currentHistoryCursor = sortedEntries[1][1];
        console.log("No Cursor, returning 2nd to newest: " + sortedEntries[1][0] + " : " + sortedEntries[1][1]);
        return sortedEntries[1][0]; // Return the location key
    }
    // Find cursor's current index in the freshly sorted array
    const currentIndex = sortedEntries.findIndex(entry => entry[1] === currentHistoryCursor);
    // Edge Case: The cursor was pruned (e.g., fell off the 24-item limit)
    if (currentIndex === -1) {
        console.warn("Cursor date no longer exists. Resetting to newest.");
        currentHistoryCursor = sortedEntries[0][1];
        return sortedEntries[0][0];
    }
    // Edge Case: We hit the end of the history
    if (currentIndex >= sortedEntries.length - 1) {
        console.log("You have reached the oldest stored location.");
        currentHistoryCursor = sortedEntries[0][1];
        return sortedEntries[0][0];
    }
    // Success: Grab the next older item, update the cursor, and return
    const nextOlderEntry = sortedEntries[currentIndex + 1];
    currentHistoryCursor = nextOlderEntry[1]; // Update anchor
    // console.log("Returning next oldest...");
    return nextOlderEntry[0]; // Return the location key
}

function undoNavigation() {
    const storedData = localStorage.getItem('previousLocations_' + bookId);
    if (!storedData) return null;
    
    const locationMap = new Map(JSON.parse(storedData));

    const keyString = getNextOlderLocation(locationMap);
    // --- Differentiate parts of string ---
    const parts = keyString.split(',');
    const rawPercent = parts.pop().trim();     // Plucks the last item
    const rawTimestamp = parts.pop().trim();   // Plucks the second to last item
    const cfi = parts.join(',').trim();        // Glues the rest back together for the CFI
    // console.log(rawPercent + "%");

    if (cfi) {
        jumpToCFI(cfi, false);
    }
}

// Compare two ISO-8601 timestamps as real instants rather than strings:
// '2026-01-01T10:00:00.500Z' and '2026-01-01T10:00:00.500000+00:00' encode
// the same instant but compare "wrong" lexicographically, which made the
// client and server disagree on which copy of the history was newer.
function compareLocationTimes(a, b) {
  const msA = Date.parse(a);
  const msB = Date.parse(b);
  if (!Number.isNaN(msA) && !Number.isNaN(msB)) {
    return msA - msB;
  }
  // Unparseable entries fall back to the old lexicographic comparison.
  return a < b ? -1 : (a > b ? 1 : 0);
}

function getMostRecent(locationMap) {
  // Return null if the map is empty or invalid
  if (!locationMap || locationMap.size === 0) return null;

  let newestKey = null;
  let newestTime = null;

  for (const [location, isoString] of locationMap.entries()) {
    // If we haven't set a time yet, OR if the current timestamp is more
    // recent (compared as an instant, see compareLocationTimes), update
    // our trackers.
    if (newestTime === null || compareLocationTimes(isoString, newestTime) > 0) {
      newestTime = isoString;
      newestKey = location;
    }
  }

  return [newestKey, newestTime];
}

function getLastVisitedLocation() {
    const storedData = localStorage.getItem('previousLocations_' + bookId);
    if (!storedData) return null;
    
    const locationMap = new Map(JSON.parse(storedData));
    return getMostRecent(locationMap);
}

function removeOldest(locationMap) {
  if (locationMap.size === 0) return;

  let oldestKey = null;
  let oldestTime = null;

  for (const [location, isoString] of locationMap.entries()) {
    if (oldestTime === null || isoString < oldestTime) {
      oldestTime = isoString;
      oldestKey = location;
    }
  }

  if (oldestKey !== null) {
    locationMap.delete(oldestKey);
  }
}

function addToPreviousLocations(localHistoryItem, readAtDate) {
    const storedData = localStorage.getItem('previousLocations' + "_" + bookId);
    // console.log(localHistoryItem);
    const newParts      = localHistoryItem.split(',');
    const newPercent    = newParts.pop().trim();     // Plucks the last item
    const newTimestamp = newParts.pop().trim();   // Plucks the second to last item
    const newCfi       = newParts.join(',').trim();        // Glues the rest back together for the CFI


    // If data exists, parse it into an array and make a Map. Otherwise, start a fresh Map.
    let previousLocations = storedData ? new Map(JSON.parse(storedData)) : new Map();

    let lastSaved = getLastVisitedLocation();
    if (lastSaved) {
        let lastLocation = lastSaved[0];
        let lastDate     = lastSaved[1]; 
        const parts = lastLocation.split(',');
        const lastPercent = parts.pop().trim();     // Plucks the last item
        const lastTimestamp = parts.pop().trim();   // Plucks the second to last item
        const lastCfi = parts.join(',').trim();        // Glues the rest back together for the CFI

        // Early return if CFI matches, or if percent/timestamp are too close, 
        // or if the read dates are less than 5000s apart
        if (
            ( (lastCfi === newCfi) && (Math.abs(new Date(readAtDate) - new Date(lastDate)) < 10000 ) ) || 
            (Math.abs(newPercent - lastPercent) < 1 && Math.abs(newTimestamp - lastTimestamp) < 60) || 
            (Math.abs(new Date(readAtDate) - new Date(lastDate)) < 5000)
        ) {
            // console.log("Early Return!@");
            return;
        }
    }
    previousLocations.set(localHistoryItem, readAtDate);
    
    // Use a while loop to guarantee the size never exceeds 24
    while (previousLocations.size > 24) {
        // console.log("Over 24! Pruning oldest...");
        removeOldest(previousLocations);
    }
    
    const arrayToSave = Array.from(previousLocations.entries());
    // console.log(JSON.stringify(arrayToSave));
    
    // Save back to localStorage
    localStorage.setItem('previousLocations' + "_" + bookId, JSON.stringify(arrayToSave));
    if (!offlineMode) {
        sendToDjango(bookId, arrayToSave);
    }
}

function showPreviousLocationModal() {
    const settingsOverlay = document.getElementById("settings-overlay");
    settingsOverlay.style.display = 'block';
    const listContainer = document.getElementById('history-list');
    listContainer.innerHTML = ''; // Clear old data

    const storedData = localStorage.getItem('previousLocations' + "_" + bookId);
    if (!storedData) {
        listContainer.innerHTML = '<p>No history found.</p>';
        document.getElementById('history-modal').style.display = 'block';
        return;
    }

    const locationMap = new Map(JSON.parse(storedData));

    // Convert to array and sort by Date (Newest first)
    const sortedEntries = Array.from(locationMap.entries()).sort((a, b) => {
        return b[1].localeCompare(a[1]); 
    });

    // Generate UI for each location
    sortedEntries.forEach(([keyString, dateString]) => {
        
        // --- Differentiate parts of string ---
        const parts = keyString.split(',');
        const rawPercent = parts.pop().trim();     // Plucks the last item
        const rawTimestamp = parts.pop().trim();   // Plucks the second to last item
        const cfi = parts.join(',').trim();        // Glues the rest back together for the CFI
        
        // Format the numbers so they look nice
        const timestamp = parseFloat(rawTimestamp);
        const percent = parseFloat(rawPercent).toFixed(2) + '%'; // e.g. "2.21%"

        // Format the date for the UI
        const formattedDate = new Date(dateString).toLocaleDateString([], { 
            month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' 
        });

        // Create the list item
        const li = document.createElement('li');
        
        // --- TEXT INFO ---
        const infoSpan = document.createElement('span');
        infoSpan.innerHTML = `<strong>${percent}</strong> <span style="color:gray; font-size: 0.9em;">(${formattedDate})</span>`;
        
        // --- ACTIONS CONTAINER ---
        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'history-actions';

        // Assemble the row
        if (epubPresent) {
            // epub.js Button
            const epubBtn = document.createElement('button');
            epubBtn.innerHTML = `<p style='display: flex'>
                <svg xmlns="http://www.w3.org/2000/svg" class="one-rem-icon" fill="currentColor" viewBox="0 0 512 512" style="min-width: unset">
                    <path d="M 256 455.1111111111111 Q 254.22222222222223 453.3333333333333 218.66666666666666 437.3333333333333 L 218.66666666666666 437.3333333333333 L 218.66666666666666 437.3333333333333 Q 182.22222222222223 422.22222222222223 128 419.55555555555554 Q 108.44444444444444 419.55555555555554 85.33333333333333 423.1111111111111 Q 63.111111111111114 425.77777777777777 42.666666666666664 430.22222222222223 Q 24 434.6666666666667 12.444444444444445 437.3333333333333 Q 0.8888888888888888 440.8888888888889 0 440.8888888888889 Q 0 440.8888888888889 0 440.8888888888889 L 0 396.44444444444446 L 0 396.44444444444446 L 0 92.44444444444444 L 0 92.44444444444444 Q 0.8888888888888888 90.66666666666667 39.111111111111114 74.66666666666667 Q 77.33333333333333 59.55555555555556 142.22222222222223 56.888888888888886 Q 191.11111111111111 58.666666666666664 223.11111111111111 67.55555555555556 Q 255.11111111111111 77.33333333333333 256 78.22222222222223 Q 257.77777777777777 77.33333333333333 291.55555555555554 67.55555555555556 Q 325.3333333333333 58.666666666666664 369.77777777777777 56.888888888888886 Q 434.6666666666667 59.55555555555556 472.8888888888889 74.66666666666667 Q 511.1111111111111 90.66666666666667 512 92.44444444444444 L 512 396.44444444444446 L 512 396.44444444444446 L 512 440.8888888888889 L 512 440.8888888888889 Q 512 440.8888888888889 499.55555555555554 437.3333333333333 Q 488 434.6666666666667 469.3333333333333 430.22222222222223 Q 448.8888888888889 425.77777777777777 426.6666666666667 423.1111111111111 Q 403.55555555555554 419.55555555555554 384 419.55555555555554 Q 329.77777777777777 422.22222222222223 293.3333333333333 437.3333333333333 Q 257.77777777777777 453.3333333333333 256 455.1111111111111 L 256 455.1111111111111 Z M 469.3333333333333 386.6666666666667 L 469.3333333333333 119.11111111111111 L 469.3333333333333 386.6666666666667 L 469.3333333333333 119.11111111111111 Q 464 117.33333333333333 458.6666666666667 114.66666666666667 Q 425.77777777777777 101.33333333333333 369.77777777777777 99.55555555555556 Q 332.44444444444446 100.44444444444444 302.22222222222223 109.33333333333333 Q 287.1111111111111 112.88888888888889 279.1111111111111 115.55555555555556 Q 279.1111111111111 115.55555555555556 279.1111111111111 115.55555555555556 Q 278.22222222222223 115.55555555555556 277.3333333333333 116.44444444444444 L 277.3333333333333 398.22222222222223 L 277.3333333333333 398.22222222222223 Q 277.3333333333333 398.22222222222223 278.22222222222223 398.22222222222223 Q 278.22222222222223 398.22222222222223 278.22222222222223 398.22222222222223 Q 297.77777777777777 390.22222222222223 325.3333333333333 384 Q 352 377.77777777777777 383.1111111111111 376.8888888888889 Q 404.44444444444446 376.8888888888889 426.6666666666667 379.55555555555554 Q 449.77777777777777 383.1111111111111 469.3333333333333 386.6666666666667 L 469.3333333333333 386.6666666666667 Z M 234.66666666666666 398.22222222222223 L 234.66666666666666 115.55555555555556 L 234.66666666666666 398.22222222222223 L 234.66666666666666 115.55555555555556 Q 233.77777777777777 115.55555555555556 232.88888888888889 115.55555555555556 Q 225.77777777777777 112 212.44444444444446 108.44444444444444 Q 184 100.44444444444444 142.22222222222223 99.55555555555556 Q 86.22222222222223 101.33333333333333 53.333333333333336 114.66666666666667 Q 47.111111111111114 117.33333333333333 42.666666666666664 119.11111111111111 L 42.666666666666664 386.6666666666667 L 42.666666666666664 386.6666666666667 Q 62.22222222222222 383.1111111111111 85.33333333333333 379.55555555555554 Q 107.55555555555556 376.8888888888889 128.88888888888889 376.8888888888889 Q 160 377.77777777777777 186.66666666666666 384 Q 213.33333333333334 390.22222222222223 233.77777777777777 398.22222222222223 Q 233.77777777777777 398.22222222222223 233.77777777777777 398.22222222222223 Q 234.66666666666666 398.22222222222223 234.66666666666666 398.22222222222223 L 234.66666666666666 398.22222222222223 Z">
                    </path>
                </svg>&nbsp;Read</p>`;
            epubBtn.onclick = () => {
                jumpToCFI(cfi);
            };
            actionsDiv.appendChild(epubBtn);   
        }
        if (audioPresent) {
            // Audio Sync Button
            const audioBtn = document.createElement('button');
            audioBtn.innerHTML = `
                    <p style='display: flex'><svg xmlns="http://www.w3.org/2000/svg" class="one-rem-icon" viewBox="0 0 32 32" style='min-width: unset'>
                        <path fill="currentColor" d="M16 5C9.937 5 5 9.938 5 16v8c0 1.645 1.355 3 3 3h3v-9H7v-2c0-4.984 4.016-9 9-9s9 4.016 9 9v2h-4v9h3c1.645 0 3-1.355 3-3v-8c0-6.063-4.938-11-11-11zM7 20h2v5H8c-.566 0-1-.434-1-1zm16 0h2v4c0 .566-.434 1-1 1h-1z"></path>
                    </svg> Listen: (${formatTime(timestamp)}) </p>`;
            audioBtn.onclick = () => {
                const audioEl = document.getElementById('audio-player'); 
                if (audioEl) {
                    audioEl.currentTime = timestamp;
                    playAudio();
                    closeModal();
                    collapse();
                }
            };
            actionsDiv.appendChild(audioBtn);   
        }
        li.appendChild(infoSpan);
        li.appendChild(actionsDiv);
        listContainer.appendChild(li);
    });

    // Show the modal
    document.getElementById('history-modal').style.display = 'block';
}

async function updateLastReadPosition() {
    if (!loadingComplete) {
        return;
    }
    if (pauseProgressUpdate) {
        // console.log("Was paused, unpausing...");
        pauseProgressUpdate = false;
        return;
    }
    currentHistoryCursor = null;
    // console.log("Updating last read position...");
    const last_read_data = new FormData();
    last_read_data.append('csrfmiddlewaretoken', getCSRFToken());
    let localHistoryItem = null;

    // Epub location. Only sent when an epub is on this page: the backend
    // treats a missing field as "leave the stored value alone", so a
    // text-less reader can no longer wipe the CFI another device saved.
    if (epubPresent) {
        const currentEpubCFI = updateEpubProgress();
        // console.log("New ePub location: ", currentEpubCFI);
        last_read_data.append('text_location', currentEpubCFI);
        localHistoryItem = addToLocalHistoryItem(localHistoryItem, currentEpubCFI);
    } else {
        // console.log("NO EPUB ON PAGE");
        localHistoryItem = addToLocalHistoryItem(localHistoryItem, "")
    }

    if (audioPresent) {
        const timestampOrEquiv = updateAudioProgress();
        last_read_data.append('audio_location', timestampOrEquiv);
        localHistoryItem = addToLocalHistoryItem(localHistoryItem, timestampOrEquiv);
    } else {
        // 0 in the history item keeps its 3-part format (cfi, time, percent);
        // the backend ignores audio_location=0 as "no audio on this page".
        localHistoryItem = addToLocalHistoryItem(localHistoryItem, 0);
    }
    // Included to satisfy backend API. Comic Locations are tracked in thier player, comics.js 
    last_read_data.append('comic_location', 0);

    let curr_progress_percentage = getPercentageProgress(audio, rendition);
    localHistoryItem = addToLocalHistoryItem(localHistoryItem, curr_progress_percentage);
    let readAtDate = new Date().toISOString();
    // Only send a finite percentage: NaN used to abort the entire save
    // server-side ("cannot convert float NaN to integer").
    if (Number.isFinite(curr_progress_percentage)) {
        last_read_data.append('progress_percentage', curr_progress_percentage);
    }
    last_read_data.append('time_remaining', isFinite(document.getElementById("time_remaining").content) ? document.getElementById("time_remaining").content : -1)
    last_read_data.append('last_read_at', readAtDate);

    if (!offlineMode) {
        try {
            //send http request to update database
            navigator.sendBeacon(`/progress/${document.getElementById('book_id').content}/`, last_read_data);
        } catch (error) {
            console.log("Error sending progress update: ", error);
        }   
    }
    // Update local History
    addToPreviousLocations(localHistoryItem, readAtDate);
}

async function calculateTimeRemaining() {
    let estimateSecs = null;     // most recent estimate in seconds
    if (audio && audio.duration) {
        const secsLeft = audio.duration - audio.currentTime;
        formatTimeRemaining(secsLeft);
        return;
    }
    
    let currentPercent = getPercentageProgress(audio, rendition);
    // console.log("Current Percent:", currentPercent);
    let percentRemaining = (100 - currentPercent) / 100;
    // console.log("Percent Remaining: ", percentRemaining);
    // console.log("Total Words: ", totalWords);
    let wordsRemaining = totalWords * percentRemaining;
    // console.log("Words Remaining: ", wordsRemaining);
    // 238wpm is average reading speed, 60 seconds in a minute
    estimateSecs = (wordsRemaining / 238) * 60 ;
    // console.log("Seconds Remaining: ", estimateSecs);
    
    formatTimeRemaining(estimateSecs);
}

function updatePercentageProgress() {
    const progressElement = document.getElementById('percent-progress');
    const progressValue = getPercentageProgress(audio, rendition);

    // Check if the element exists AND if the progress value is actually a valid number
    if (progressElement && progressValue != null && !isNaN(progressValue)) {
        progressElement.innerHTML = Math.floor(progressValue) + "%";
    }
}
// ------^ PROGRESS TRACKING ^------

function playAudioAtCfi(cfiRange) {
    if(!mapping) return
    // Adjust back one second to ensure selected word itself played, not just subsequent audio.
    jumpToTime((updateAudioTimestampFromTextLocation(cfiRange, mapping) - 1), false);
    hidePopup();
}

// -----v POP-UP BUTTONS v-----
// Hide the popup.
function hidePopup() {
    // Reference to the popup element
    const popup = document.getElementById('textPopup');
    popup.style.display = 'none';
    document.getElementById("definition").style.display = 'none';
}

// Display the popup at the given coordinates.
function showPopup(x, y, selectedText, cfiRange) {
    //console.log(selectedText, " : ", cfiRange);
    document.getElementById("definition-details").innerHTML = '<summary style="display: none"></summary>';
    if (selectedText.trim().length > 1) {
        updateButtons(selectedText, cfiRange);
        // Subtract px to place above selection
        adjustPopupPlacement(x, y - 55);
    }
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
            showPopup(e.target.getBoundingClientRect().left, e.target.getBoundingClientRect().top, "clickedhighlight", cfiRange);
        });

    });

    // Get the selected text and add it as a highlight option
    book.getRange(cfiRange).then(function (range) {
        if (range) {
            let displayText = "H- " + selectedText.slice(0, 40);
            let annotation = document.createElement('li');
            annotation.classList.add('annotation-item');

            let annotationLink = document.createElement('a');
            annotationLink.textContent = displayText;
            annotationLink.dataset.cfi = cfiRange;
            annotationLink.classList.add('bookmarkOrHighlightLink');
            annotationLink.href = "#"

            annotationLink.addEventListener("click", function (e) {
                let cfi = this.dataset.cfi;
                // console.log("link: ", link);
                rendition.display(cfi);
                closeModal();
                collapse();
            });
            annotation.append(annotationLink);

            const iconTemplate = document.getElementById('bookmark-icon-template');
            // Clone the SVG element from the template's content
            const iconClone = iconTemplate.content.cloneNode(true);
            // Prepend the cloned SVG to the target list item
            annotation.prepend(iconClone);

            // Append the option to the bookmarks list
            document.getElementById('annotations-list').appendChild(annotation);
            saveTitleLocation('highlight', cfiRange, displayText);
        }
    });

    hidePopup();
}

function removeHighlight(cfi) {
    rendition.annotations.remove(cfi, "highlight");
    removeTitleLocation("highlight", cfi);

    const listItems = document.getElementById('annotations-list').children;
    Array.from(listItems).forEach(function (li) {
        // Get the value from the data-value attribute
        const link = li.querySelector('.bookmarkOrHighlightLink');
        const currCfi = link ? link.dataset.cfi : null;
        let epub_location = new ePub.CFI();

        if (currCfi) {
            // Check if the text content starts with "B-"
            if (link.textContent.trim().startsWith("H-")) {
                if (currCfi === cfi) {
                    removeThisAnnotation(link);
                }
            }
        }
    });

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
// -----^ POP-UP/BUTTONS ^-----

function openModal() {
    let modalOpen = false;
    let allModals = document.querySelectorAll('.modal');
    for (const modal of allModals) {
        if (modal.style.display === 'flex') {
            modalOpen = true;
        }
    }
    // console.log("Open Modal? ", modalOpen);
    return modalOpen;
}

function bookmark(bookmarkText, cfiRange) {
    // Get the selected text and add it as a bookmark option
    book.getRange(cfiRange).then(function (range) {
        if (range) {
            let displayText = "B- " + bookmarkText.slice(0, 40);
            let annotation = document.createElement('li');
            annotation.classList.add('annotation-item');

            let annotationLink = document.createElement('a');
            annotationLink.textContent = displayText;
            annotationLink.dataset.cfi = cfiRange;
            annotationLink.classList.add('bookmarkOrHighlightLink');
            annotationLink.href = "#"

            annotationLink.addEventListener("click", function (e) {
                let cfi = this.dataset.cfi;
                // console.log("link: ", link);
                rendition.display(cfi);
                closeModal();
                collapse();
            });
            annotation.append(annotationLink);

            const iconTemplate = document.getElementById('bookmark-icon-template');
            // Clone the SVG element from the template's content
            const iconClone = iconTemplate.content.cloneNode(true);
            // Prepend the cloned SVG to the target list item
            annotation.prepend(iconClone);

            // Append the option to the bookmarks list
            document.getElementById('annotations-list').appendChild(annotation);
            saveTitleLocation('bookmark', cfiRange, displayText);
        }
    });
    hidePopup();
}

function removeTitleLocation(bookmark_type, cfiRange) {
    // console.log("Deleting...");
    var data = new FormData();
    data.append('csrfmiddlewaretoken', getCSRFToken());
    data.append('text_location', cfiRange);
    data.append('bookmark_type', bookmark_type);
    navigator.sendBeacon(`/books/delete-bookmark/${bookId}/`, data);
}

function removeBookmarksOnPage() {
    // console.log("Removing Bookmarks on Page!");
    let bkmrkToDelete = [];
    const currentLocation = rendition ? rendition.currentLocation() : null;

    // Get all <li> children from the <ul>
    const listItems = document.getElementById('annotations-list').children;

    if (currentLocation && currentLocation.start && currentLocation.end) {
        const startCfi = currentLocation.start.cfi;
        const endCfi = currentLocation.end.cfi;

        // Loop over the <li> elements
        Array.from(listItems).forEach(function (li) {
            // Get the value from the data-value attribute
            const link = li.querySelector('.bookmarkOrHighlightLink');
            const cfi = link ? link.dataset.cfi : null;
            let epub_location = new ePub.CFI();

            if (cfi) {
                // Check if the text content starts with "B-"
                if (link.textContent.trim().startsWith("B-")) {
                    let after_page_start = epub_location.compare(cfi, startCfi);
                    let before_page_end = epub_location.compare(endCfi, cfi);

                    if (after_page_start && before_page_end) {
                        // This bookmark is on the current page, so we *don't* delete it.
                        // console.log("Bookmark is on the current page:", cfi);
                    } else {
                        // This bookmark is NOT on the current page, so add it for deletion.
                        // Push an object with a 'value' property to match the other function's expectation.
                        bkmrkToDelete.push({ value: cfi });
                    }
                }
            }
        });
    }
    bkmrkToDelete.forEach(function (bookmark) {
        for (let i = listItems.length - 1; i >= 0; i--) {
            const li = listItems[i];
            const link = li.querySelector('.bookmarkOrHighlightLink');

            // Check the link's dataset for the matching cfi
            if (link && link.dataset.cfi == bookmark.value) {
                if (link.textContent.trim().startsWith("B-")) {
                    rendition.annotations.remove(link.dataset.cfi, "bookmark");
                    removeTitleLocation("bookmark", link.dataset.cfi);
                }
                li.remove();
                break;
            }
        }
    });
    return;
}

function removeThisAnnotation(span) {
    // console.log("Removing the specified annotation!!");
    
    const li = span.parentElement;
    const link = li.querySelector('.bookmarkOrHighlightLink');
    // console.log("Removing specified link!", link.textContent);
    if (link.textContent.trim().startsWith("B-")) {
        rendition.annotations.remove(link.dataset.cfi, "bookmark");
        removeTitleLocation("bookmark", link.dataset.cfi);
    } else if (link.textContent.trim().startsWith("H-")) {
        rendition.annotations.remove(link.dataset.cfi, "highlight");
        removeTitleLocation("highlight", link.dataset.cfi);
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

// Helper function to send bookmark/highlight data to the backend (TitleLocation model)
function saveTitleLocation(bookmark_type, cfiRange, displayText) {
    if (offlineMode) {
        return;
    }
    // console.log("Saving...");
    var data = new FormData();
    data.append('csrfmiddlewaretoken', getCSRFToken());
    data.append('text_location', cfiRange);
    data.append('location_text_snippet', displayText)
    data.append('bookmark_type', bookmark_type);
    // Include dummy values for these fields if needed
    data.append('audio_location', 0);
    data.append('progress_percentage', 0);
    data.append('comic_location', 0);
    navigator.sendBeacon(`/bookmarks/${bookId}/`, data);
}

function handleLinkClick(event) {
    const link = event.currentTarget;
    const cfi = link.dataset.cfi;
    // console.log("Jumping...");
    
    jumpToCFI(cfi);
}

function jumpToCFI(cfi, updateProgress = true) {
    if (playing) {
        pauseAudio();   
    }
    if (!updateProgress) {
        pauseProgressUpdate = true;
        // console.log("Pausing prog updates...");
    } else { // If not a navigationUndo, hide ui
        closeModal();
        collapse();
    }
    // console.log("Jumping to: ", cfi);
    rendition.display(cfi).then( () => {
        calculateTimeRemaining();
        updatePercentageProgress();
    }
    );
}

// Display an ePub CFI with a chapter-level fallback: if the deep node path is
// broken (e.g. a re-epubbed file), load the chapter, then the book start.
function restoreEpubPosition(cfi) {
    // rendition.display() returns a Promise.
    // We must chain a .catch() to handle async rendering failures.
    rendition.display(cfi).catch((displayError) => {
        console.warn("Failed to load exact CFI. Attempting fallback...", displayError);

        // Fallback Strategy: Strip the deep node traversal and just load the chapter
        // Turns: epubcfi(/6/22[chapter-8.xhtml]!/4/2/50/1:221)
        // Into:  epubcfi(/6/22[chapter-8.xhtml])
        const baseSpineMatch = cfi.match(/(epubcfi\([^!]+)/);

        if (baseSpineMatch && baseSpineMatch[1]) {
            const fallbackCFI = baseSpineMatch[1] + ")";
            console.log("Falling back to base chapter:", fallbackCFI);

            rendition.display(fallbackCFI).catch((fallbackError) => {
                console.error("Fallback failed, loading book start.", fallbackError);
                rendition.display(); // Absolute fallback: load the start of the book
            });
        } else {
            // If Regex fails, just load the start of the book
            rendition.display();
        }
    });
}

// Used when there is no local/synced history at all: seed the resume from the
// server's last_read_position (rendered into the page by the player view as
// the ebook_location / audio_location metas). Without this, a fresh device
// opened every book at the start even when the database held the real
// position.
function restoreFromServerPosition() {
    const cfiMeta = document.getElementById('ebook_location');
    const audioMeta = document.getElementById('audio_location');
    // The template renders None as the literal string "None"; treat that and
    // empty content as "no saved position".
    const serverCfi = (cfiMeta && cfiMeta.content && cfiMeta.content !== 'None')
        ? cfiMeta.content : null;
    const serverAudio = Number(audioMeta ? audioMeta.content : "");
    let restored = false;
    if (epubPresent && serverCfi) {
        console.log("No local history; restoring server EBOOK position: ", serverCfi);
        restoreEpubPosition(serverCfi);
        restored = true;
    }
    if (audioPresent && Number.isFinite(serverAudio) && serverAudio > 0) {
        console.log("No local history; restoring server AUDIO position: ", serverAudio);
        jumpToTime(serverAudio);
        restored = true;
    }
    return restored;
}

function jumpToTime(time, updateProgress = true) {
    // console.log(time);
    if (Number.isNaN(time)) {
        return;
    }
    if (time < 0) {
        time = 0;
    }
    audio.currentTime = time;
    // console.log("Time Jump...");
    if (updateProgress) {
        updateLastReadPosition();
    }
}

function processCues(track, rendition) {
    // console.log('in Proccess cues');
    if (track && rendition) {
        // console.log('vtt track Ready');
        // var cues = track.cues;
        // console.log("Number of Cues: ", cues.length);

        var old_word_highlights = [];
        track.addEventListener('cuechange', () => {
            //console.log('New Cue: ');
            old_word_highlights.forEach(h_range => {
                // Remove prev highlighted CFIs
                //console.log("Removing: ", cfiRange);
                try {
                    if (rendition) {
                        rendition.annotations.remove(h_range, "highlight");
                        rendition.annotations.remove(h_range, "underline");   
                    }
                } catch (error) {
                    console.log("cuechange error: ", error);
                }
            });
            // To account for rapid DOM updating keep a log of the last several and ensure they have been removed
            if (old_word_highlights.length > 10) {
                old_word_highlights = [];
            }

            if (document.visibilityState === 'hidden') {
                    return; 
            }

            const activeCue = track.activeCues[0];
            if (activeCue && playing) {
                const h_range = activeCue.text;
                let EpubCFI = new ePub.CFI();
                // console.log("Range: ", h_range);
                // console.log("BOP: ", currentBOP);
                // console.log("EOP: ", currentEOP);
                if (!highlightCuesProccessing) {
                    highlightCuesProccessing = true;


                    function pageHighlightUpdates() {
                        return new Promise((resolve, reject) => {
                            // If current EOP is before the currently highlighted/playing range, then display the new range
                            try {
                                if (EpubCFI && EpubCFI != undefined) {
                                    if (EpubCFI.compare(currentEOP, h_range) !== 1) {
                                        // console.log("1 - Displaying Range: ", h_range);
                                        rendition.display(h_range);
                                    }
                                    // If the currently highlighted/playing range is before the beggining of the current page, then display the new range
                                    if (EpubCFI.compare(h_range, currentBOP) !== 1) {
                                        // console.log("2 - Displaying Range: ", h_range);
                                        rendition.display(h_range);
                                    }
                                }
                            } catch (error) {
                                console.log("Eror with cfi <> timestamp: ", error);
                                // rendition.display(saved) ? rendition.display(saved) : rendition.display();
                            }

                            if (h_range) {
                                //console.log(document.getElementById("highlight-synced").checked);
                                if (rendition && document.getElementById("highlight-synced").checked && loadingComplete) {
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
                        });
                    }
                    pageHighlightUpdates().then((result) => {
                        console.log("The promise returned:", result);
                        highlightCuesProccessing = false;
                    });

                }
            }
        });
    }
    // console.log('Done Proccessing Cues...');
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
    if(!mapping) return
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
    // console.log(`Updated audio time to ${newTimestamp} seconds, based on text location ${selectedKey}`);
    return newTimestamp;
}

async function fetchAudioMapping(filename) {
    const url = filename;
    try {
        const response = await fetch(url, {
            credentials: 'include',   // match the <link> preload
        });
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

function formatTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secondsRemaining = Math.floor(seconds % 60);

    // Format to always show two digits for minutes and seconds
    const formattedMinutes = minutes < 10 ? '0' + minutes : minutes;
    const formattedSeconds = secondsRemaining < 10 ? '0' + secondsRemaining : secondsRemaining;
    const formattedHours = hours < 10 ? '0' + hours : hours;

    return `${formattedHours}:${formattedMinutes}:${formattedSeconds}`;
}

// The actual fetch call to Django
const sendToDjango = debounce((bookId, locationsArray) => {
    // Read the token from the csrftoken cookie rather than a form input:
    // audio-only player pages have no csrfmiddlewaretoken input, and the old
    // querySelector threw before the fetch could run, so those books never
    // synced their reading history across devices.
    const csrfToken = getCSRFToken();
    if (!csrfToken) {
        console.error('Sync skipped: no CSRF token available.');
        return;
    }

    fetch('/api/sync-locations/', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': csrfToken
        },
        body: JSON.stringify({
            book_id: bookId,
            locations: locationsArray
        })
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === 'success') {
            // Django returns the merged, authoritative list
            const serverLocations = data.locations;
            
            // Overwrite localStorage with the server's truth
            localStorage.setItem('previousLocations_' + bookId, JSON.stringify(serverLocations));
            
            console.log('Successfully merged and synced with backend.');
        } else {
            console.error('Sync rejected by server:', data.message || data.status);
        }
    })
    .catch(error => console.error('Sync failed:', error));
}, 3000); // Waits 3 seconds after the last update to send

// Push the current history to the server immediately using sendBeacon. The
// debounced fetch above is lost if the tab closes inside its 3 second window,
// which kept the last pages read out of the cross-device resume history while
// the /progress/ beacon (which uses sendBeacon) survived. sendBeacon also
// survives page teardown. It cannot set custom headers, so the CSRF token
// travels in the form body (the server accepts that shape).
function flushHistorySync() {
    if (offlineMode || !bookId) {
        return;
    }
    const csrfToken = getCSRFToken();
    if (!csrfToken) {
        return;
    }
    const storedData = localStorage.getItem('previousLocations_' + bookId);
    if (!storedData) {
        return;
    }
    const payload = new FormData();
    payload.append('csrfmiddlewaretoken', csrfToken);
    payload.append('book_id', bookId);
    payload.append('locations', storedData);
    let queued = false;
    try {
        queued = navigator.sendBeacon('/api/sync-locations/', payload);
    } catch (error) {
        console.log("Error flushing history sync:", error);
    }
    if (!queued) {
        // Beacon not queued (rare); fall back to an immediate keepalive fetch
        fetch('/api/sync-locations/', {
            method: 'POST',
            keepalive: true,
            body: payload
        })
        .catch(error => console.error('History flush failed:', error));
    }
}

// ------ Long Press Handling ------
// The function to start the timer
function startHold(event, func) {
    // Prevent right-clicks from triggering the long press
    if (event.type === 'mousedown' && event.button !== 0) return;
    if (timeoutId) {
        clearTimeout(timeoutId);
    }
    timeoutId = setTimeout(func, 1000);
}

// Function to cancel the timer
function cancelHold(event) {
    if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
    }
}
// ------^ Long Press Handling ^------

function toggleCarMode() {
    // console.log("Toggling!!!!");
    document.getElementById("control-row").classList.toggle("driving-mode");
}