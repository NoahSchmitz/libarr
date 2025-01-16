var toggleSidebar = document.getElementById("toggleSidebar");
const sidebar = document.getElementById("sidebar");
// Attach event listener to the button
if (toggleSidebar){
    toggleSidebar.addEventListener("click", toggleVisibility);
}

// Initially hide sidebar on mobile
document.addEventListener("DOMContentLoaded", function () {
    if (window.matchMedia("(max-width: 600px)").matches) {
        if (sidebar) {
            sidebar.style.display = "none";
        }
    }

});

// Function to toggle visibility
function toggleVisibility() {
    if (sidebar.style.display === "none") {
        sidebar.style.display = "flex";
    }
    else {
        sidebar.style.display = "none";
    }
}

// Handles the 'sticky' scrolling of the header, sidebar, and TOC
const header = document.querySelector('header');
const toc = document.querySelector('#toc')
var lastScrollY = 0;
let scheduled = false;

window.addEventListener('scroll', () => {
  if (!scheduled) {
    requestAnimationFrame(() => {
      
        //console.log('last scrollY: ' + lastScrollY)
        let currentScrollY = window.scrollY;
        //console.log('current scrollY: ' + currentScrollY)
        if (currentScrollY > lastScrollY + 100) {
            // Scrolling down
            //console.log("Down: " + scrollY)
            lastScrollY = currentScrollY;
            //console.log("setting last scroll to: " + lastScrollY);
            if (header) {
                header.style.top = '-3.5rem';
            }
            if (sidebar) {
                sidebar.style.top = '0rem';
            }
            if (toc) {
                toc.style.top = '0rem';
            }
        } else if (currentScrollY < lastScrollY - 100) {
            // Scrolling up
            //console.log("Up: " + scrollY)
            lastScrollY = currentScrollY;
            if (header) {
                header.style.top = '0';
            }
            if (sidebar) {
                sidebar.style.top = '2.8rem';
            }
            if (toc) {
                toc.style.top = '3rem';
            }
        }
        scheduled = false;
    });
    scheduled = true;
  }
});

// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function() {
    // Set theme from local storage on page load
    const currentTheme = localStorage.getItem('theme') ? localStorage.getItem('theme') : null;
    try {
        if (currentTheme) {
            document.documentElement.setAttribute('data-theme', currentTheme);
        }
    }
    catch (e) {
        console.log(e);
    }
});