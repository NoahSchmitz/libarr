/**
 * main.js
 * This script handles the dynamic behavior of the sidebar, theme settings, image loading,
 * marquee scrolling, and sticky header functionality.
 * It is accessible to all site pages.
 */

// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function () {
    // Define breakpoints
    const PHONE_MAX = 600;
    const TABLET_MAX = 850;
    // Set theme from local storage on page load
    const CURRENT_THEME = localStorage.getItem('theme') ? localStorage.getItem('theme') : null;
    const SCROLL_HIDE_THRESHOLD = 100;
    const MARQUEE_SCROLL_MIN_LENGTH = 15;

    // ---USER SETTINGS--- 
    if (CURRENT_THEME) {
        document.documentElement.setAttribute('data-theme', CURRENT_THEME);
    }

    let uiFont = document.getElementById('ui-font').content;
    if (uiFont) {
        document.documentElement.style.setProperty('--default-font', uiFont);
    }

    let rounded_corners = document.getElementsByName('rounded_corners')[0].content;
    if (rounded_corners) {
        if (rounded_corners === 'True') {
            document.documentElement.style.setProperty('--optional-radius', '1rem');
        }
        else {
            document.documentElement.style.setProperty('--optional-radius', '0rem');
        }
    }
    // ---END USER SETTINGS---

    // ---IMAGE LOADING---
    // Idea From: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/js13kGames/Loading#images
    // Load images after pageload async, using data-src attribute
    const io = new IntersectionObserver((entries, obs) => {
        entries.forEach(e => {
            if (e.isIntersecting) {
                const img = e.target;
                img.src = img.dataset.src;
                img.onload = () => img.removeAttribute('data-src');
                obs.unobserve(img);
            }
        });
    });
    document.querySelectorAll('img[data-src]').forEach(img => io.observe(img));
    // ---END IMAGE LOADING---

    // ---MARQUEE SCROLLING---
    function scaleValue(x, n = 20) {
        const maxInput = 100;
        const maxOutput = 30;
        // Clamp x into the valid domain [0, maxInput]
        const clamped = Math.max(0, Math.min(x, maxInput));
        // Normalize to [0,1]
        const ratio = clamped / maxInput;
        // Apply power-law: ratio^n
        return maxOutput * Math.pow(ratio, n);
    }

    const marqueeTexts = document.querySelectorAll(".marquee-text");
    marqueeTexts.forEach((marqueeText) => {
        // Check overflow
        if (marqueeText.textContent.trim().length > MARQUEE_SCROLL_MIN_LENGTH) {
            marqueeText.style.animation = `scroll-left ${scaleValue(marqueeText.textContent.trim().length, 2)}s linear forwards`;
        }
    });
    // ---END MARQUEE SCROLLING---

    const sidebar = document.getElementById("sidebar");
    const toggleButton = document.getElementById("toggleSidebar");

    // Helper, determine device type by window width
    function getDeviceType() {
        const width = window.innerWidth;
        if (width < PHONE_MAX) {
            return "phone";
        } else if (width < TABLET_MAX) {
            return "tablet";
        } else {
            return "desktop";
        }
    }

    // Set the sidebar state by applying a CSS class
    // and saving the state in localStorage.
    function setSidebarState(state) {
        // Remove any previous state classes
        sidebar.classList.remove("sidebar-hidden", "sidebar-collapsed", "sidebar-expanded");
        if (state === "hidden") {
            sidebar.classList.add("sidebar-hidden");
        } else if (state === "collapsed") {
            sidebar.classList.add("sidebar-collapsed");
        } else if (state === "expanded") {
            sidebar.classList.add("sidebar-expanded");
        }
        localStorage.setItem("sidebarState", state);
    }

    // Return the default state based on the device type.
    function getDefaultState(deviceType) {
        if (deviceType === "phone") return "hidden";
        if (deviceType === "tablet") return "hidden";
        if (deviceType === "desktop") return "expanded";
    }

    // Toggle between states depending on device type.
    function toggleState() {
        console.log("Toggling sidebar state");
        const deviceType = getDeviceType();
        // Get current state from localStorage or use default if not set.
        let currentState = localStorage.getItem("sidebarState") || getDefaultState(deviceType);

        if (deviceType === "phone" || deviceType === "tablet") {
            // For phones and tablets: toggle between hidden and collapsed.
            if (currentState === "hidden") {
                setSidebarState("collapsed");
            } else {
                setSidebarState("hidden");
            }
        } else {
            // For tablets and desktops: toggle between collapsed and expanded.
            if (currentState === "collapsed") {
                setSidebarState("expanded");
            } else {
                setSidebarState("collapsed");
            }
        }
    }

    const deviceType = getDeviceType();
    let savedState = localStorage.getItem("sidebarState");
    if (deviceType === "phone") {
        savedState = "hidden"
    } else
        if (!savedState || savedState === "hidden") {
            // Use default state based on device if none saved.
            savedState = getDefaultState(deviceType);
            localStorage.setItem("sidebarState", savedState);
        }
    setSidebarState(savedState);

    function expandSidebar() {
        console.log("Expanding sidebar");
        // Toggle between states depending on device type.
        const deviceType = getDeviceType();
        // Get current state from localStorage or use default if not set.
        let currentState = localStorage.getItem("sidebarState") || getDefaultState(deviceType);

        if (deviceType === "phone" || deviceType === "tablet") {
            // For phones and tablets: toggle between hidden and collapsed.
            setSidebarState("collapsed");
        } else {
            // For tablets and desktops: toggle between collapsed and expanded.
            setSidebarState("expanded");
        }
    }

    function minimizeSidebar() {
        console.log("Minimizing sidebar");
        const deviceType = getDeviceType();

        if (deviceType === "phone" || deviceType === "tablet") {
            // For phones and tablets: toggle between hidden and collapsed.
            setSidebarState("hidden");
        } else {
            // For tablets and desktops: toggle between collapsed and expanded.
            setSidebarState("collapsed");
        }
    }

    // Attach toggle function to the button.
    toggleButton.addEventListener("mouseover", expandSidebar);
    sidebar.addEventListener("mouseover", expandSidebar);
    sidebar.addEventListener("mouseout", minimizeSidebar);
    toggleButton.addEventListener("mouseout", minimizeSidebar);

    // Handles the 'sticky' scrolling of the header, sidebar, and TOC
    const header = document.querySelector('header');
    const toc = document.querySelector('#toc')
    let lastScrollY = 0;
    let scheduled = false;

    window.addEventListener('scroll', () => {
        if (!scheduled) {
            requestAnimationFrame(() => {

                //console.log('last scrollY: ' + lastScrollY)
                let currentScrollY = window.scrollY;
                //console.log('current scrollY: ' + currentScrollY)
                if (currentScrollY > lastScrollY + SCROLL_HIDE_THRESHOLD) {
                    // Scrolling down
                    //console.log("Down: " + scrollY)
                    lastScrollY = currentScrollY;
                    //console.log("setting last scroll to: " + lastScrollY);
                    if (header) {
                        header.style.top = '-4.25rem';
                    }
                    if (sidebar) {
                        sidebar.style.top = '1rem';
                    }
                    if (toc) {
                        toc.style.top = '0rem';
                    }
                } else if (currentScrollY < lastScrollY - SCROLL_HIDE_THRESHOLD) {
                    // Scrolling up
                    //console.log("Up: " + scrollY)
                    lastScrollY = currentScrollY;
                    if (header) {
                        header.style.top = '0';
                        header.style.paddingTop = '1rem';
                    }
                    if (sidebar) {
                        if (getDeviceType() === 'phone') {
                            sidebar.style.top = '4rem';
                        } else {
                            sidebar.style.top = '1rem';
                        }
                    }
                    if (toc) {
                        toc.style.top = '3rem';
                    }
                } else if (currentScrollY < 1) {
                    // No significant scroll
                    //console.log("No significant scroll: " + scrollY)
                    if (header) {
                        header.style.paddingTop = '0rem';
                    }
                }
                scheduled = false;
            });
            scheduled = true;
        }
        document.addEventListener('contextmenu', e => e.preventDefault());
    });

    // Add window resize event listener
    window.addEventListener('resize', function () {
        const deviceType = getDeviceType();
        // Force phone to hidden state on resize
        if (deviceType === "phone") {
            setSidebarState(this.localStorage.getItem("sidebarState") || "hidden");
        } else if (deviceType === "tablet") {
            setSidebarState(this.localStorage.getItem("sidebarState") || "collapsed");
        }
        else {
            setSidebarState(this.localStorage.getItem("sidebarState") || "expanded");
        }
    }, false);
});