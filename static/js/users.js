function makeTableSortable(table) {
    console.log('make table sortable...');
    // Select all header cells with the class "sort-column" in the table header.
    const sortableColumns = table.querySelectorAll("thead tr .sort-column");

    sortableColumns.forEach(header => {
        header.setAttribute("role", "button");
        header.setAttribute("aria-sort", "none");

        header.addEventListener("click", function () {
            console.log("click???");
            const clickedHeader = this;
            // Get the index of the clicked header within its parent row.
            const parentRow = clickedHeader.parentElement;
            const children = Array.from(parentRow.children);
            const columnIndex = children.indexOf(clickedHeader);

            // Clear sorting classes and aria attributes from other columns.
            sortableColumns.forEach(col => {
                if (col !== clickedHeader) {
                    col.classList.remove("sort-asc", "sort-desc");
                    col.setAttribute("aria-sort", "none");
                }
            });

            // Toggle sorting class on the clicked header between ascending and descending.
            if (clickedHeader.classList.contains("sort-asc")) {
                clickedHeader.classList.remove("sort-asc");
                clickedHeader.classList.add("sort-desc");
                clickedHeader.setAttribute("aria-sort", "descending");
            } else {
                clickedHeader.classList.remove("sort-desc");
                clickedHeader.classList.add("sort-asc");
                clickedHeader.setAttribute("aria-sort", "ascending");
            }

            const ascending = clickedHeader.classList.contains("sort-asc");
            const descending = clickedHeader.classList.contains("sort-desc");

            // Get the table body and its rows.
            const tbody = table.querySelector("tbody");
            const rows = Array.from(tbody.querySelectorAll("tr"));

            // Sort the rows based on the text content of the targeted cell.
            rows.sort((rowA, rowB) => {
                const cellA = rowA.querySelectorAll("td")[columnIndex];
                const cellB = rowB.querySelectorAll("td")[columnIndex];
                const textA = cellA.textContent.trim();
                const textB = cellB.textContent.trim();

                return ascending
                    ? textA.localeCompare(textB)
                    : textB.localeCompare(textA);
            });

            // Append the sorted rows back to the tbody.
            rows.forEach(row => tbody.appendChild(row));
        });
    });
}

// Apply the functionality to all tables with the "sortable" class.
document.querySelectorAll(".sortable").forEach(table => {
    makeTableSortable(table);
});
