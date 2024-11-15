const toggleSidebar = document.getElementById("toggleSidebar") as HTMLButtonElement;
const sidebar = document.getElementById("sidebar") as HTMLDivElement;
const profile = document.getElementById("profile") as HTMLLinkElement;

document.addEventListener("DOMContentLoaded", function () {
    if (window.matchMedia("(max-width: 600px)").matches) {
        sidebar.style.display = "none";
        profile.textContent = "👤"
    }
});

// Function to toggle visibility
function toggleVisibility() {
    if (sidebar.style.display === "none") {
        sidebar.style.display = "block";
    } else {
        sidebar.style.display = "none";
    }
}

// Attach event listener to the button
toggleSidebar.addEventListener("click", toggleVisibility);