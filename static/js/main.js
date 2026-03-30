import { getDeviceType, debounce } from './utils.js';

/**
 * main.js
 * This script handles the dynamic behavior of the sidebar, theme settings, image loading,
 * marquee scrolling, and sticky header functionality.
 * It is accessible to all site pages.
 */

// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function () {
    var sidebarPinnedOpen = false;
    var sidebarHovered = false;
    var toggleHovered = false;
    document.querySelector("body").style.overflowX = "hidden";
    document.querySelector("body").style.overflowY = "auto";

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

    let rounded_corners = document.getElementById('rounded_corners').content;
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
                if (img.dataset.src != "None") {
                    img.src = img.dataset.src;   
                }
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
            if (document.documentElement.getAttribute("data-theme") === "Paper-White") {
                marqueeText.style.animation = `scroll-left ${scaleValue(marqueeText.textContent.trim().length, 2)}s steps(1, start) forwards`;
            } else {
                marqueeText.style.animation = `scroll-left ${scaleValue(marqueeText.textContent.trim().length, 2)}s linear forwards`;
            }
        }
    });
    // ---END MARQUEE SCROLLING---

    // ---SIDEBAR LOGIC---
    const sidebar = document.getElementById("sidebar");
    const toggleButton = document.getElementById("toggle-sidebar");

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

    function pinOpenSidebar() {
        sidebarPinnedOpen = true;
        // Move ontop ui, eg, page turn buttons
        document.getElementById('sidebar-wrapper').style.zIndex = 'var(--z-modal)';
        toggleButton.classList.add("pinned");
        if (getDeviceType() === 'desktop') {
            setSidebarState('expanded');
        } else {
            setSidebarState("collapsed");
        }
    }

    // This works fairly well, but there are undesirable edgecases where you were hovered over an expanded bar when you left the page, but on the next pageload. 
    // Restore sidebar state from localstorage
    // const initialSidebarState = localStorage.getItem('sidebarState');
    // console.log('Initial Sidebar state is: ', initialSidebarState);
    // if (initialSidebarState != "" && initialSidebarState != null && initialSidebarState != 'hidden') {
    //     setSidebarState(initialSidebarState);
    // } else {
    //     setSidebarState("hidden");
    // }

    const initiallyPinned = localStorage.getItem('sidebarPinnedOpen');
    console.log("Initially Pinned: ", initiallyPinned);
    if (initiallyPinned != "" && initiallyPinned != null && initiallyPinned === 'true') {
        pinOpenSidebar();
    }
    //---Local sidebar state restored--- 

    function toggleState() {
        if (sidebarPinnedOpen) {
            sidebarPinnedOpen = false;
            toggleButton.classList.remove("pinned");
            setSidebarState("hidden");
            // Move beneath ui, eg page turn buttons.
            document.getElementById('sidebar-wrapper').style.zIndex = 'var(--z-layered-on-main)';
        } else {
            pinOpenSidebar();
        }
        localStorage.setItem('sidebarPinnedOpen', sidebarPinnedOpen);
        // console.log("Sidebar Pinned Open: ", sidebarPinnedOpen);
    }

    function toggleEndHover() {
        // console.log("END TOGGLE hovering...");
        toggleHovered = false;
        setTimeout(checkPostHoverLoc, 100);
    }

    function checkPostHoverLoc() {
        // console.log("timeout...");
        if (!sidebarHovered && !sidebarPinnedOpen && !toggleHovered) {
            setSidebarState('hidden');
            // Move beneath ui, eg page turn buttons.
            document.getElementById('sidebar-wrapper').style.zIndex = 'var(--z-layered-on-main)';
        }
    }

    function toggleHover() {
        toggleHovered = true;
        // console.log("hovering menu toggle button...");
        if (sidebar.classList.contains("sidebar-hidden")) {
            // console.log("Showing Sidebar on: ", getDeviceType());
            if (getDeviceType() === 'desktop') {
                setSidebarState('expanded');
            } else {
                setSidebarState("collapsed");
            }
            // Move ontop ui, eg, page turn buttons
            document.getElementById('sidebar-wrapper').style.zIndex = 'var(--z-modal)';
        }
    }

    function hoverSidebar() {
        sidebarHovered = true;
    }

    function endHoverSidebar() {
        sidebarHovered = false;
        // console.log("END SIDEBAR hovering...");
        setTimeout(checkPostHoverLoc, 100);
    }

    function hoverSidebarNav() {
        // console.log("Hovering NAV...");
        if (getDeviceType() != 'phone') {
            setSidebarState('expanded');
        }
    }

    function endHoverSidebarNav() {
        if (getDeviceType() != 'desktop') {
            setSidebarState('collapsed');   
        }
    }

    // Attach toggle function to the button.
    toggleButton.addEventListener("click", toggleState);

    toggleButton.addEventListener("mouseenter", toggleHover);
    toggleButton.addEventListener("mouseleave", toggleEndHover);

    document.getElementById("sidebar-wrapper").addEventListener("mouseenter", hoverSidebar);
    document.getElementById("sidebar-wrapper").addEventListener("mouseleave", endHoverSidebar);

    sidebar.addEventListener("mouseenter", hoverSidebarNav);
    sidebar.addEventListener("mouseleave", endHoverSidebarNav);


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
                // console.log('current scrollY: ' + currentScrollY)
                if (currentScrollY < 1 && document.title === "Content Settings") {
                    document.getElementById("ContentDescription").style.zIndex = "var(--z-floating)";
                } else if (document.title === "Content Settings"){
                    document.getElementById("ContentDescription").style.zIndex = "unset";
                }
                if (currentScrollY > lastScrollY + SCROLL_HIDE_THRESHOLD) {
                    // Scrolling down
                    //console.log("Down: " + scrollY)
                    lastScrollY = currentScrollY;
                    //console.log("setting last scroll to: " + lastScrollY);
                    const deviceType = getDeviceType();
                    // Get current state from localStorage or use default if not set.
                    let amountToScroll = '-8rem';
                    if (header) {
                        header.style.top = amountToScroll;
                    }
                    if (toggleButton) {
                        toggleButton.style.top = amountToScroll;
                    }
                    if (toc) {
                        toc.style.top = '0rem';
                    }
                } else if (currentScrollY < lastScrollY - SCROLL_HIDE_THRESHOLD) {
                    // Scrolling up
                    // console.log("Up: " + scrollY)
                    lastScrollY = currentScrollY;
                    if (header) {
                        header.style.top = '0rem';
                    }
                    if (toggleButton) {
                        toggleButton.style.top = '0rem';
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

    window.addEventListener('resize', debounce(
        (function () {
                const deviceType = getDeviceType();
                const manuallySetState = this.localStorage.getItem("sidebarState");
                // console.log('Resizing ', deviceType, '...');
                // Force phone or player page(has el w/ book_id id) to hidden state on resize
                if (deviceType === "phone" || (document.getElementById("book_id"))) {
                    setSidebarState( manuallySetState || "hidden");
                } else if (deviceType != "desktop") {
                    setSidebarState(manuallySetState || "collapsed");
                }
                else {32
                    setSidebarState(manuallySetState || "expanded");
                }
            }), 300
        ));

    // I gather sniffing the user agent isn't best practice, bc everyone lies in thier UA.
    // Nevertheless - If there is an erroneous positive, the select box focus won't end until you click off, 
    // and then click something else w/ left mouse (default behavior). Which is not even a problem per-se, but it bugs me. 
    // This works in the blink based browsers I have tried.
    let areWeUsingFF = /mozilla/i.test(navigator.userAgent) && /mozilla/i.test(navigator.userAgent) && (!/like gecko/i.test(navigator.userAgent))
    //console.log("Are we in FF? ", areWeUsingFF);
    if (!areWeUsingFF) {
        document.querySelectorAll("select").forEach(select => {
            select.addEventListener('mouseleave', () => {
                //console.log("mouse left select");
                select.blur();
            });
        });
    }
});