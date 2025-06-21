/**
 * main.js
 * This script handles the dynamic behavior of the sidebar, theme settings, image loading,
 * marquee scrolling, and sticky header functionality.
 * It is accessible to all site pages.
 */

// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function () {
    var sidebarPinnedOpen = false;
    document.querySelector("body").style.overflowX = "hidden";
    document.querySelector("body").style.overflowY = "auto";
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
            if (e.isIntersecting && !e.target.classList.contains("preloaded-img")) {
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

    // This is a little helper to scale things non-linearly w/ the length of the text.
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
            if (document.documentElement.getAttribute("data-theme") === "Paperwhite") {
                marqueeText.style.animation = `scroll-left ${scaleValue(marqueeText.textContent.trim().length, 2)}s steps(1, start) forwards`;
            } else {
                marqueeText.style.animation = `scroll-left ${scaleValue(marqueeText.textContent.trim().length, 2)}s linear forwards`;
            }
        }
    });
    // ---END MARQUEE SCROLLING---

    // ---SIDEBAR LOGIC---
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
        sidebar.classList.remove("sidebar-expanded", "sidebar-collapsed", "sidebar-hidden",);
        if (state === "hidden") {
            sidebar.classList.add("sidebar-hidden");
        } else if (state === "collapsed") {
            sidebar.classList.add("sidebar-collapsed");
        } else if (state === "expanded") {
            sidebar.classList.add("sidebar-expanded");
        }
        localStorage.setItem("sidebarState", state);
    }

    setSidebarState("hidden");
    //---Local sidebar state restored--- 

    function toggleState() {
        if (sidebarPinnedOpen) {
            sidebarPinnedOpen = false;
            toggleButton.classList.remove("pinned");
            setSidebarState("hidden");
        } else {
            sidebarPinnedOpen = true;
            toggleButton.classList.add("pinned");
            setSidebarState("collapsed");
        }
        console.log("Sidebar Pinned Open: ", sidebarPinnedOpen);
    }

    function expandSidebar() {
        //console.log("Expanding sidebar");
        // Toggle between states depending on device type.
        const deviceType = getDeviceType();
        // Get current state from localStorage or use default if not set.
        if (deviceType !== "phone") {
            setSidebarState("expanded");
        }
    }

    function collapseSidebar() {
        //console.log("Minimizing sidebar");
        const deviceType = getDeviceType();
        setSidebarState("collapsed");
    }

    var inHoverArea = false;

    function sidebarEndHover() {
        //console.log("END hovering...");
        if (!sidebarPinnedOpen) {
            setSidebarState("hidden");
        }
        inHoverArea = false;
    }

    function toggleEndHover() {
        //console.log("END TOGGLE hovering...");
        setTimeout(() => {
            if (!inHoverArea) {
                sidebarEndHover();
            }
        }, 100);
    }

    function sidebarAreaBeginHover() {
        //console.log("entered Hover area");
        inHoverArea = true;
    }

    function toggleHover() {
        //console.log("hovering...");
        if (sidebar.classList.contains("sidebar-hidden")) {
            //console.log("Showing Sidebar!");
            setSidebarState("collapsed");
        }
    }

    // Attach toggle function to the button.
    toggleButton.addEventListener("click", toggleState);
    toggleButton.addEventListener("mouseenter", toggleHover);
    toggleButton.addEventListener("mouseleave", toggleEndHover);
    document.getElementById("sidebar-wrapper").addEventListener("mouseover", sidebarAreaBeginHover);
    document.getElementById("sidebar-wrapper").addEventListener("mouseout", sidebarEndHover);

    sidebar.addEventListener("mouseover", expandSidebar);
    sidebar.addEventListener("mouseout", collapseSidebar);


    //---SCROLLING LOGIC---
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
                    if (toggleButton) {
                        toggleButton.style.top = '-4.25rem';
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
                        header.style.top = '0rem';
                    }
                    if (toggleButton) {
                        toggleButton.style.top = '0rem';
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
                }
                scheduled = false;
            });
            scheduled = true;
        }
        document.addEventListener('contextmenu', e => e.preventDefault());
    });
    //---END SCROLLING LOGIC---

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

    // I gather sniffing the user agent isn't best practice, bc everyone lies in thier UA.
    // Nevertheless - If there is an erroneous positive, the select box focus won't end until you click off, 
    // and then click something else w/ left mouse (default behavior). Which is not even a problem per-se, but it bugs me. 
    // This works in the blink based browsers I have tried.
    let areWeUsingFF = /mozilla/i.test(navigator.userAgent) && /mozilla/i.test(navigator.userAgent) && (!/like gecko/i.test(navigator.userAgent))
    console.log("Are we in FF? ", areWeUsingFF);
    if (!areWeUsingFF) {
        document.querySelectorAll("select").forEach(select => {
            select.addEventListener('mouseleave', () => {
                //console.log("mouse left select");
                select.blur();
            });
        });
    }
});