/**
 * Logic for sorting and filtering the library grid.
 * This script handles the sorting of items by title, author, or date added,
 * and filtering by media type (e.g., books, audiobooks, synced titles).
 */
import { getCSRFToken, getDeviceType, sort, heartListener } from './utils.js';

document.addEventListener('DOMContentLoaded', () => {
    // Library Grid Elements
    const container = document.getElementById('library-grid');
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
        localStorage.setItem("filter", mediaSelect.value);
    });

    // Initialize Media type filtering from localstorage
    const initialFilter = localStorage.getItem("filter");
    // console.log("Initial Filter: ", initialFilter);
    if (initialFilter != "" && initialFilter != null) {
        container.classList.add('filter-' + initialFilter);
        updateBookQuant();
        // console.log("updating select val from: ", mediaSelect.value);
        mediaSelect.value = initialFilter;
        // console.log("to: ", mediaSelect.value)
    }

    // initialize favourite filtering from localstorage
    const favouriteFilterBtn = document.getElementById('favsBtn');
    const initialFavFilter = localStorage.getItem("filteredByFav");
    if (initialFavFilter != "" && initialFavFilter != null && initialFavFilter === "true") {
        container.classList.add("filter-fav");
        favouriteFilterBtn.classList.add('cancel');
        updateBookQuant();
    }
    favouriteFilterBtn.addEventListener('click', () => {
        container.classList.toggle("filter-fav");
        favouriteFilterBtn.classList.toggle('cancel');
        updateBookQuant();
        localStorage.setItem("filteredByFav", favouriteFilterBtn.classList.contains('cancel')); 
    });

    // initialize grouping from localStorage
    const groupBy = document.getElementById('group-by');
    // console.log("GroupBy on pageload: ", localStorage.getItem("groupBy"));
    if (localStorage.getItem("groupBy") != "" && localStorage.getItem("groupBy") != null ) {
        // console.log("Setting Group By from localStorage: ", localStorage.getItem("groupBy"));
        groupBy.value = localStorage.getItem("groupBy");
    }
    changeGrouping();

    groupBy.addEventListener('change', () => {
        changeGrouping();
    });

    function changeGrouping() {
        // console.log("Changing grouping...");
        const sortDirectionBtn = document.getElementById("sort-direction");
        let reversed = null;
        if (sortDirectionBtn.dataset.reversed === "true") {
            // console.log("reversed!!!");
            reversed = true;
        } else {
            // console.log("NOT reversed!!!");
            reversed = false;
        }
        // console.log("sort order reversed? ", reversed);
        const groupBy = document.getElementById('group-by');
        const sortBy = document.getElementById('sort-select');
        if (groupBy.value === "author") {
            // console.log("Goruping by author...")
            groupByAuthor(reversed);
            sortBy.style.display = "none";
            localStorage.setItem("groupBy", "author");
        } else
        if (groupBy.value == "none") {
            // console.log("no grouping...");
            noGrouping();
            sortBy.style.display = "flex";
            localStorage.setItem("groupBy", "none");
        }
    }

    function noGrouping() {
        const bookCards = Array.from(container.querySelectorAll('.rounded-rectangle'));
        container.innerHTML = "";
        bookCards.forEach((card) => {
            container.appendChild(card);
        });
        return true;
    }

    function groupByAuthor(reverse = false) {
        const bookCards = Array.from(container.children);

        container.innerHTML = "";
        const groups = new Map();
        for (let i = 0; i < bookCards.length; i++) {
            const author = bookCards[i].dataset.author || 'Unknown';
            if (!groups.has(author)) groups.set(author, []);
            groups.get(author).push(bookCards[i]);
        }

        let sortableGroups = Array.from(groups);
        sortableGroups.sort((a, b) => {
            // Compare author names (key is index 0)
            // localeCompare is better than < > for text (handles accents correctly)
            return a[0].localeCompare(b[0]);
        });
        // Reverse if requested
        if (reverse) {
            sortableGroups.reverse();
        }

        sortableGroups.forEach(([author, authorCards]) => {
            const wrapper = document.createElement('div');
            wrapper.classList.add('library-row', 'minimal-scrollbar');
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
 
    // Initialize sorting from localstorage
    const sortBy = document.getElementById('sort-select');
    const initialSort = localStorage.getItem('sortBy');


    // Initialize sort direction reversal from local storage
    const initialReversal = localStorage.getItem('initiallyReversed') === 'true';
    // console.log("Raw localstorage value: ", localStorage.getItem('initiallyReversed'));
    // console.log("interpreted boolean form: ", initialReversal);

    if (initialSort != "" && initialSort != null ) {
        // console.log("Initial sort: ", initialSort, "Reversed? ", initialReversal);
        sortBy.value = initialSort;
        sort(initialReversal, initialSort);
        // console.log('Performed initial sort...');
    }
    
    // Sort Library Grid by Added/Title/Author
    sortBy.addEventListener('change', () => {
        sort(document.getElementById("sort-direction").dataset.reversed === "true", sortBy.value);
        localStorage.setItem('sortBy', sortBy.value);
    });

    const sortDirectionBtn = document.getElementById("sort-direction");
    sortDirectionBtn.addEventListener("click", () => {
        // console.log("When clicked, was: ", sortDirectionBtn.dataset.reversed);
        let reversed = sortDirectionBtn.dataset.reversed === "false";
        if (reversed) {
            sortDirectionBtn.dataset.reversed = "true";
        } else {
            sortDirectionBtn.dataset.reversed = "false";
        }
        localStorage.setItem('initiallyReversed', reversed);
        if (sortBy.style.display != 'none') {
            sort(reversed, sortBy.value);            
        } else {
            if (noGrouping()) {
                groupByAuthor(reversed);
            }
        }
        // console.log("Now: ", sortDirectionBtn.dataset.reversed);
    });

    Array.from(document.getElementsByClassName('empty-heart')).forEach(heart => {
        // If it was empty, a click should set it full
        heartListener(heart, 'full-heart');
    });

    Array.from(document.getElementsByClassName('full-heart')).forEach(heart => {
        // If it was full, a click should set it empty
        heartListener(heart, 'empty-heart');
    });

    const sortAndFilterBar = document.getElementById("sort-container");
    const header = document.querySelector('header');
    var ro = new ResizeObserver((entries) => {
    for (let entry of entries) {
        let getHeight = sortAndFilterBar.getBoundingClientRect().height;
        header.style.minHeight = `${getHeight}px`;
    }
    });
    ro.observe(sortAndFilterBar);

});