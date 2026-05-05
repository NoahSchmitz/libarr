export function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    toast.classList.remove('hidden');

    setTimeout(() => {
        toast.classList.remove('show');
        toast.classList.add('hidden');
    }, 3000);
}

export function adjustPopupPlacement(x, y) {
    const viewer = document.getElementById("viewer");
    const popup = document.getElementById('textPopup');

    // first pass—stick it where we asked
    popup.style.left = x + 'px';
    popup.style.top = y + 'px';
    popup.style.display = 'flex';

    // measure bounds
    const viewerBounds = viewer.getBoundingClientRect();
    const popupBounds = popup.getBoundingClientRect();

    let finalX = x;
    let finalY = y;

    // if it overflows right edge
    if (popupBounds.right > viewerBounds.right) {
        finalX -= (popupBounds.right - viewerBounds.right);
    }
    // if it overflows bottom edge
    if (popupBounds.bottom > viewerBounds.bottom) {
        finalY -= (popupBounds.bottom - viewerBounds.bottom);
        if (finalY < 0) finalY = 0;
    }
    // if it overflows top edge
    if (popupBounds.top < viewerBounds.top) {
        finalY -= (popupBounds.top - viewerBounds.top);
        if (finalY < 0) finalY = 0;
    }
    // console.log(popupBounds.top, " - ", viewerBounds.top);
    

    popup.style.left = finalX + 'px';
    popup.style.top = finalY + 'px';
}

export function getDeviceType() {
    const PHONE_MAX = 720;
    const TABLET_MAX = 850;
    const LARGE_TABLET = 1200;
    // const LARGE_TABLET
    const width = window.innerWidth;
    if (width < PHONE_MAX) {
        return "phone";
    } else if (width < TABLET_MAX) {
        return "tablet";
    } else if (width < LARGE_TABLET) {
        return "largeTablet";
    } else {
        return "desktop";
    }
}

// Set the sidebar state by applying a CSS class
// and saving the state in localStorage.
export function setSidebarState(state) {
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

export function closeAnyModal() {
    const overlay = document.getElementById('overlay');
    let modals = document.querySelectorAll('.modal');
    overlay.style.display = 'none';
    modals.forEach(modal => {
        modal.style.display = 'none';
    });
}

export function getCSRFToken() {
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

export function keyFor(u, origin = self?.location?.origin || window.location.origin) {
  const url = new URL(u, origin);
  url.hash = '';
  return url.href;            // always full absolute URL
}

export async function sort(reversed = false, sortByType = "title") {
    const container = document.getElementById('library-grid');
    const items = Array.from(container.children);
    const key = sortByType;

    try {
        const sorter = (a, b) => {
            // Safely access values, defaulting to empty string if missing
            const valA = a.dataset[key] || ""; 
            const valB = b.dataset[key] || "";

            return reversed 
                ? valB.localeCompare(valA) 
                : valA.localeCompare(valB);
        };

        items.sort(sorter);
    } catch (error) {
        console.log('Error sorting items:', error);
    }

    // Apply the new order
    items.forEach((el, idx) => {
        el.style.order = idx; 
    });
}

export function heartListener(heart, fullOrEmpty) {
    heart.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        let bookIdToHeart = heart.id.split('-')[2];
        heart.style.display = "none";
        document.getElementById(`${fullOrEmpty}-${bookIdToHeart}`).style.display = "block";
        toggleHeart(bookIdToHeart, fullOrEmpty === 'full-heart');
    });
}

function toggleHeart(bookId, liked) {
    let isHearted = 0;
    if (liked) {
        isHearted = 1;
    }

    const data = {
        "bookId":    bookId,
        "favourite": isHearted,
    };

    fetch(`/player/display-settings/${bookId}/`, {
        method:  "POST",
        headers: {
            "Content-Type": "application/json",
            "X-CSRFToken":  getCSRFToken(),
        },
        credentials: "include",
        body: JSON.stringify(data),
    })
    .catch(error => {
        console.error("An error occurred:", error);
    });
}

export function updateBookQuant() {
    const container = document.getElementById('library-grid');
    const visibleCount = countVisibleItems();
    console.log(`There are ${visibleCount} items visible`);
    document.getElementById("number-of-books").innerHTML = `${visibleCount}`
    if (visibleCount != Array.from(container.querySelectorAll('.rounded-rectangle')).length) {
        document.getElementById("filtered").style.display = "block";
    } else {
        document.getElementById("filtered").style.display = "none";
    }
}

function countVisibleItems() {
    const container = document.getElementById('library-grid');
    return Array.from(container.querySelectorAll('.rounded-rectangle'))
        .filter(el => window.getComputedStyle(el).display !== 'none')
        .length;
}

export function convertRemToPixels(rem) {    
    return rem * parseFloat(getComputedStyle(document.documentElement).fontSize);
}

export function closeModal() {
    // console.log("Hiding Modal!");
    let allModals = document.querySelectorAll('.modal');
    for (const modal of allModals) {
        modal.style.display = 'none';
    }
    if (document.getElementById("settings-overlay") != null) {
        const settingsOverlay = document.getElementById("settings-overlay");
        settingsOverlay.style.display = 'none';
    }
    if (document.getElementById("search-results") != null) {
        const textSearchResults = document.getElementById("search-results");
        textSearchResults.innerHTML = '';   
    }
    hideHeader();
}

export function showHeader() {
    const header = document.querySelector("header");
    header.style.backgroundColor = "rgba(var(--background-color), .95)"
    header.style.boxShadow = "var(--custom-drop-shadow)";
    document.getElementById("navigation").style.display = "flex";
    

    const timeRemaining = document.getElementById("time_remaining");
    const percent_progress = document.getElementById("percent-progress");
    if (getDeviceType() === "desktop") {
        timeRemaining.style.alignSelf = "unset";
        timeRemaining.style.opacity = "1.0";
    } else {
        timeRemaining.style.opacity = "0";
    }
    percent_progress.style.alignSelf = "unset";
    percent_progress.style.opacity = "1.0";
}

export function hideHeader() {
    if (!document.getElementById("navigation")) {
        return;
    }
    const header = document.querySelector("header");
    header.style.backgroundColor = "transparent";
    header.style.boxShadow = "none";
    document.getElementById("navigation").style.display = "none";

    const timeRemaining = document.getElementById("time_remaining");
    const percent_progress = document.getElementById("percent-progress");
    timeRemaining.style.alignSelf = "start";
    timeRemaining.style.opacity = "0.5";
    percent_progress.style.alignSelf = "start";
    percent_progress.style.opacity = "0.5";
}

// Utility function to delay the API call
export function debounce(func, wait) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}