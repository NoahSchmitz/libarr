
let recentAddCheck = document.getElementById('recently-added-visible');
let recentRel = document.getElementById('recent-releases-visible');
let libraryVisible = document.getElementById('library-visible');
let username = document.getElementById('user_name').value;
let square = document.getElementById('square');
let round = document.getElementById('round');
let fontSelect = document.getElementById('interface-font-select')
let customEpubDefault = document.getElementById('custom-epub-default');

document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll('input[name="wispar_theme"]').forEach(radio => {
        radio.addEventListener('click', () => toggleTheme(radio.value));
    });
    var theme = localStorage.getItem('theme') ? localStorage.getItem('theme') : null;
    if (theme) {
        document.getElementById(theme + '_theme').checked = true;
    } else {
        document.getElementById('Modern Light_theme').checked = true;
    }

    fontSelect.value = document.getElementById('ui-font').content;

    // Home Screen Settings
    recentAddCheck.addEventListener('click', () => updateUserSetting("home-screen"));
    recentRel.addEventListener('click', () => updateUserSetting("home-screen"));
    libraryVisible.addEventListener('click', () => updateUserSetting("home-screen"));
    fontSelect.addEventListener('change', () => updateFont(fontSelect.value));
    customEpubDefault.addEventListener('click', () => updateUserSetting("custom-epub"));

    var rounded_corners = document.getElementsByName('rounded_corners')[0].content
    if (rounded_corners === 'True') {
        round.checked = true;
    } else {
        square.checked = true;
    }
    square.addEventListener('click', () => updateUI('square'));
    round.addEventListener('click', () => updateUI('round'));
});

function updateFont(font) {
    document.documentElement.style.setProperty('--default-font', font);
    updateUserSetting("uiFont");
}


function updateUserSetting(setting_element) {
    console.log('Updating Setting!');
    const form = document.getElementById(setting_element);
    const formData = new FormData(form);
    fetchThis(form.action, "POST", formData);
}

function updateUI(style) {
    if (style === 'round') {
        document.documentElement.style.setProperty('--optional-radius', '1rem');
    }
    else {
        document.documentElement.style.setProperty('--optional-radius', '0rem');
    }
    const form = document.getElementById("radius");
    const formData = new FormData(form);
    fetchThis(form.action, "POST", formData)
}

function fetchThis(url, method, formData) {
    fetch(url, {
        method: method,
        body: formData,
        credentials: 'include',
    })
        .then(response => {
            if (response.ok) {
                console.log("Successful...");
            } else {
                console.error("Error...", response.statusText);
            }
        })
        .catch(error => {
            console.error("Error with the request:", error);
        });
}

export function toggleTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
}

