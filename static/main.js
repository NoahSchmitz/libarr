var toggleSidebar = document.getElementById("toggleSidebar");
var sidebar = document.getElementById("sidebar");
var profile = document.getElementById("profile");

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

function toggleTheme(isDark) {
    var element = document.body;
    if(isDark)
    {
        element.classList.toggle("dark-mode");
    }
    else
    {
        element.classList.toggle("light-mode");
    }
    
}