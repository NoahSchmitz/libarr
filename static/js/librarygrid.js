/**
 * Logic for sorting and filtering the library grid.
 * This script handles the sorting of items by title, author, or date added,
 * and filtering by media type (e.g., books, audiobooks, synced titles).
 */

document.addEventListener('DOMContentLoaded', () => {
    // Library Grid Elements
    const container = document.getElementById('library-grid');
    const select = document.getElementById('sort-select');
    const mediaSelect = document.getElementById('media-select');


    function countVisibleItems() {
        return Array.from(container.querySelectorAll('.rounded-rectangle'))
            .filter(el => window.getComputedStyle(el).display !== 'none')
            .length;
    }

    // Filter Library Grid by Media Type
    mediaSelect.addEventListener('change', () => {
        container.className = 'filter-' + mediaSelect.value;
        const visibleCount = countVisibleItems();
        console.log(`There are ${visibleCount} items visible`);
        document.getElementById("number-of-books").innerHTML = `${visibleCount}`
        if (visibleCount != Array.from(container.querySelectorAll('.rounded-rectangle')).length) {
            document.getElementById("filtered").style.display = "block";
        } else {
            document.getElementById("filtered").style.display = "none";
        }
    });

    // Sort Library Grid by Added/Title/Author
    select.addEventListener('change', () => {
        sort();
    });

    let reversed = true;
    document.getElementById("sort-direction").addEventListener("click", () => {
        sort(reversed);
        if (reversed) {
            reversed = false;
        } else {
            reversed = true;
        }
    });

    function sort(reversed = false) {
        // 1. Gather items
        const items = Array.from(container.children);

        // 2. Sort by selected data attribute
        const key = select.value;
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
});