var toggleSidebar = document.getElementById("toggleSidebar");
var sidebar = document.getElementById("sidebar");

document.addEventListener("DOMContentLoaded", function () {
    if (window.matchMedia("(max-width: 600px)").matches) {
        sidebar.style.display = "none";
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

function toggleTheme(theme)
{
    if(theme === "dark")
    {
        document.documentElement.setAttribute('data-theme', 'dark');
    }
    else if(theme === 'light')
    {
        document.documentElement.setAttribute('data-theme', 'light');
    }
}