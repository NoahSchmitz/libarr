var toggleSidebar = document.getElementById("toggleSidebar");
var sidebar = document.getElementById("sidebar");
var profile = document.getElementById("profile");

document.addEventListener("DOMContentLoaded", function () {
    if (window.matchMedia("(max-width: 600px)").matches) {
        sidebar.style.display = "none";
        profile.textContent = "👤";
    }

});

document.addEventListener("DOMContentLoaded", async function () {
    try {
        const book = ePub("/static/mobydick.epub");

        // Render the book to the "epub-render" div
        const rendition = book.renderTo("epub-render", {
            manager: "continuous",
            flow: "scrolled",
            width: "100%",
            height: "100%"
        });

        // Wait for the book to be ready
        await book.ready;

        // Display the first chapter
        await rendition.display();

        // Optional: Handle rendering events
        rendition.on("rendered", function (section) {
            console.log("Rendered:", section.href);
        });

    } catch (error) {
        console.error("Error displaying the book:", error);
    }
});

// Function to toggle visibility
function toggleVisibility() {
    if (sidebar.style.display === "none") {
        sidebar.style.display = "block";
    }
    else {
        sidebar.style.display = "none";
    }
}
// Attach event listener to the button
toggleSidebar.addEventListener("click", toggleVisibility);
