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

    // Filter Library Grid by Media Type
    mediaSelect.addEventListener('change', () => {
        container.className = 'filter-' + mediaSelect.value;
    });

    // Sort Library Grid by Added/Title/Author
    select.addEventListener('change', () => {
        // 1. Gather items
        const items = Array.from(container.children);

        // 2. Sort by selected data attribute
        const key = select.value;
        try {
            items.sort((a, b) =>
                a.dataset[key].localeCompare(b.dataset[key])
            );
        } catch (error) {
            console.log('Error sorting items:', error);
        }

        // 3. Reassign order values
        items.forEach((el, idx) => {
            el.style.order = idx; // update flex order visually
        });
    });
});