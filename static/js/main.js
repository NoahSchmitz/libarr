var sidebarHidden = 'no';

// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function () {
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

    let uiFont = document.getElementById('ui-font').content;
    if (uiFont) {
        document.documentElement.style.setProperty('--default-font', uiFont);
    }

    var rounded_corners = document.getElementsByName('rounded_corners')[0].content
    if (rounded_corners) {
        if (rounded_corners === 'True') {
            document.documentElement.style.setProperty('--optional-radius', '1rem');
        }
        else {
            document.documentElement.style.setProperty('--optional-radius', '0rem');
        }
    }

    // Control if the sidebar is hidden/small/large on page load
    const sidebarSize = localStorage.getItem('sidebar-size') ? localStorage.getItem('sidebar-size') : false;
    try {
        sidebarHidden = sidebarSize;
    }
    catch (e) {
        console.log(e);
    }

    if (sidebarHidden === 'yes') {
        for (let index = 0; index < sidebarLabels.length; index++) {
            const element = sidebarLabels[index];
            element.style.display = 'none';
        }
        submenu.style.paddingLeft = '0rem';
        menu.style.alignItems = 'center';
        wLogo.style.display = 'flex';
    } else {
        for (let index = 0; index < sidebarLabels.length; index++) {
            const element = sidebarLabels[index];
            element.style.display = 'flex';
        }
        submenu.style.paddingLeft = '1.8rem';
        menu.style.alignItems = 'flex-start';
        wLogo.style.display = 'none';
    }

    // Initially hide sidebar on mobile
    if (window.matchMedia("(max-width: 600px)").matches) {
        if (sidebar) {
            sidebar.style.display = "none";
            sidebarHidden = 'yes';
            localStorage.setItem('sidebar-size', sidebarHidden);
        }
        if (submenu) {
            submenu.style.paddingLeft = '0rem';
        }
        if (wLogo) {
            wLogo.style.display = 'flex';
        }
        for (let index = 0; index < sidebarLabels.length; index++) {
            const element = sidebarLabels[index];
            element.style.display = 'none';
        }
    } 
});

var toggleSidebar = document.getElementById("toggleSidebar");
const sidebar = document.getElementById("sidebar");
// Attach event listener to the button
if (toggleSidebar){
    toggleSidebar.addEventListener("click", toggleVisibility);
}

var submenu = document.getElementById('submenu');
var sidebarLabels = document.getElementsByClassName('sidebar-text');
var wLogo = document.getElementById('W-logo');
var menu = document.getElementById('sidebar-menu');

// Function to toggle visibility
function toggleVisibility() {
    if (window.matchMedia("(max-width: 600px)").matches) {
        //console.log('smallscreen');
        if (sidebarHidden === 'yes') {
            sidebar.style.display = "flex";
            sidebarHidden = 'no';
        }
        else {
            sidebar.style.display = "none";
            sidebarHidden = 'yes';
        }
    } else {
        //console.log('bigscreen');
        if (sidebarHidden === 'yes') {
            for (let index = 0; index < sidebarLabels.length; index++) {
                const element = sidebarLabels[index];
                element.style.display = 'flex';
            }
            sidebar.style.display = "flex";
            sidebarHidden = 'no';
            localStorage.setItem('sidebar-size', sidebarHidden);
            submenu.style.paddingLeft = '1.8rem';
            menu.style.alignItems = 'flex-start';
            wLogo.style.display = 'none';
        } else {
            for (let index = 0; index < sidebarLabels.length; index++) {
                const element = sidebarLabels[index];
                element.style.display = 'none';
            }
            sidebarHidden = 'yes';
            localStorage.setItem('sidebar-size', sidebarHidden);
            submenu.style.paddingLeft = '0rem';
            menu.style.alignItems = 'center';
            wLogo.style.display = 'flex';

        }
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
                sidebar.style.top = '1rem';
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
                sidebar.style.top = '1rem';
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