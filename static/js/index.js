/**
 * index.js
 * This script handles the functionality of the Home page.
 * It allows users to scroll through horozontal rows of content.
 * Each row has next and previous buttons to navigate.
 */

document.addEventListener('DOMContentLoaded', () => {
    const SCROLL_DISTANCE = 504;
    const ROW_IDS = ['one', 'two', 'three', 'four'];

    // helper to attach next/prev handlers for a given row
    function wireRow(id) {
        const container = document.getElementById(`row-${id}`);
        if (!container) return;

        ['next', 'prev'].forEach(dir => {
            const btn = document.getElementById(`row-${id}-${dir}`);
            if (!btn) return;

            btn.addEventListener('click', event => {
                event.preventDefault();
                const offset = SCROLL_DISTANCE * (dir === 'prev' ? -1 : 1);
                if (document.documentElement.getAttribute("data-theme") === "Paper White") {
                    container.scrollBy({ left: offset, behavior: 'instant' });
                } else {
                    container.scrollBy({ left: offset, behavior: 'smooth' });
                }
                
            });
        });
    }

    // Display all selected rows
    ROW_IDS.forEach(wireRow);
});
