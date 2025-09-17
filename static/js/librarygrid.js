/**
 * Logic for sorting and filtering the library grid.
 * This script handles the sorting of items by title, author, or date added,
 * and filtering by media type (e.g., books, audiobooks, synced titles).
 */
import { getCSRFToken, getDeviceType } from './utils.js';

document.addEventListener('DOMContentLoaded', () => {
    // Library Grid Elements
    const container = document.getElementById('library-grid');
    const sortBy = document.getElementById('sort-select');
    const mediaSelect = document.getElementById('media-select');

    function countVisibleItems() {
        return Array.from(container.querySelectorAll('.rounded-rectangle'))
            .filter(el => window.getComputedStyle(el).display !== 'none')
            .length;
    }

    function removeFilters() {
        container.classList.remove("filter-synced", "filter-audio", "filter-text", "filter-comic" );
    }

    function updateBookQuant() {
        const visibleCount = countVisibleItems();
        console.log(`There are ${visibleCount} items visible`);
        document.getElementById("number-of-books").innerHTML = `${visibleCount}`
        if (visibleCount != Array.from(container.querySelectorAll('.rounded-rectangle')).length) {
            document.getElementById("filtered").style.display = "block";
        } else {
            document.getElementById("filtered").style.display = "none";
        }
    }

    // Filter Library Grid by Media Type
    mediaSelect.addEventListener('change', () => {
        removeFilters();
        container.classList.add('filter-' + mediaSelect.value);
        updateBookQuant();
    });

    const favouriteFilterBtn = document.getElementById('favsBtn'); 
    favouriteFilterBtn.addEventListener('click', () => {
        container.classList.toggle("filter-fav");
        favouriteFilterBtn.classList.toggle('cancel');
        updateBookQuant();
    });

    const groupBy = document.getElementById('group-by');
    groupBy.addEventListener('change', () => {
        sortBy.disabled = (groupBy.value !== "none");
        if (groupBy.value == "author") {
            groupByAuthor();
        }

        if (groupBy.value == "none") {
            noGrouping();
        }
    });

    function noGrouping() {
        const bookCards = Array.from(container.querySelectorAll('.rounded-rectangle'));
        container.innerHTML = "";
        console.log("asdkjaksjdh");
        bookCards.forEach((card) => {
            container.appendChild(card);
        });
    }

    function groupByAuthor() {
        const bookCards = Array.from(container.children);
        let currentAuthor = null;
        container.innerHTML = "";
        const groups = new Map();
        for (let i = 0; i < bookCards.length; i++) {
            const author = bookCards[i].dataset.author || 'Unknown';
            if (!groups.has(author)) groups.set(author, []);
            groups.get(author).push(bookCards[i]);
        }
        groups.forEach((authorCards, author) => {
            const wrapper = document.createElement('div');
            wrapper.classList.add('library-row');
            wrapper.classList.add('minimal-scrollbar');
            const header = document.createElement('h2');
            header.className = 'author-header';
            header.textContent = author;
            container.appendChild(header);

            authorCards.forEach(card => {
                wrapper.appendChild(card); // moves existing node
            });
            container.appendChild(wrapper);
        });
    }

    // Sort Library Grid by Added/Title/Author
    sortBy.addEventListener('change', () => {
        sort(false, sortBy.value);
    });

    let reversed = true;
    document.getElementById("sort-direction").addEventListener("click", () => {
        sort(reversed, sortBy.value);
        if (reversed) {
            reversed = false;
        } else {
            reversed = true;
        }
    });

    function sort(reversed = false, sortByType) {
        // 1. Gather items
        const items = Array.from(container.children);

        // 2. Sort by selected data attribute
        const key = sortByType;
        try {
            if (reversed) {
                items.sort((b, a) =>
                    a.dataset[key].localeCompare(b.dataset[key])
                );
            } else {
                items.sort((a, b) =>
                    a.dataset[key].localeCompare(b.dataset[key])
                );
            }
        } catch (error) {
            console.log('Error sorting items:', error);
        }

        // 3. Reassign order values
        items.forEach((el, idx) => {
            el.style.order = idx; // update flex order visually
        });
    }
    // Initialize sort by title
    sort(false, sortBy.value);

    Array.from(document.getElementsByClassName('empty-heart')).forEach(heart => {
        heart.addEventListener('click', (e) => {
            e.preventDefault();
            let bookIdToHeart = heart.id.split('-')[2];
            console.log(`full-heart-${bookIdToHeart}`);
            heart.style.display = "none";
            document.getElementById(`full-heart-${bookIdToHeart}`).style.display = "block";
            toggleHeart(bookIdToHeart, true);
        });
    });

    Array.from(document.getElementsByClassName('full-heart')).forEach(heart => {
        heart.addEventListener('click', (e) => {
            e.preventDefault();
            let bookIdToHeart = heart.id.split('-')[2];
            heart.style.display = "none";
            document.getElementById(`empty-heart-${bookIdToHeart}`).style.display = "block";
            toggleHeart(bookIdToHeart, false);
        });
    });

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

    //---SCROLLING LOGIC---
    // Handles the 'sticky' scrolling of the header, sidebar, and TOC
    const header = document.querySelector('header');
    let lastScrollY = 0;
    let scheduled = false;

    window.addEventListener('scroll', () => {
        const SCROLL_HIDE_THRESHOLD = 100;
        if (!scheduled) {
            requestAnimationFrame(() => {
                // console.log('last scrollY: ' + lastScrollY);
                let currentScrollY = window.scrollY;
                //console.log('current scrollY: ' + currentScrollY)
                if (currentScrollY > lastScrollY + SCROLL_HIDE_THRESHOLD) {
                    // Scrolling down
                    // console.log("Down: " + scrollY);
                    lastScrollY = currentScrollY;
                } else if (currentScrollY < lastScrollY - SCROLL_HIDE_THRESHOLD) {
                    // Scrolling up
                    // console.log("Up: " + scrollY);
                    lastScrollY = currentScrollY;
                    const deviceType = getDeviceType();
                    if (deviceType === "phone" && lastScrollY > 300) {
                        console.log("Were in a phone");
                        if (header) {
                            // console.log("header happening");
                            header.style.minHeight = '7rem';
                        }
                    } else {
                        if (header) {
                            header.style.minHeight = '3rem';
                        }
                    }
                }
                scheduled = false;
            });
            scheduled = true;
        }
        document.addEventListener('contextmenu', e => e.preventDefault());
    });
    //---END SCROLLING LOGIC---
});