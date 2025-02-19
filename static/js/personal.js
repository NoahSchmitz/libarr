
let recentAddCheck = document.getElementById('recently-added-visible');
let recentRel = document.getElementById('recent-releases-visible');
let libraryVisible = document.getElementById('library-visible');
let username = document.getElementById('user_name').value;

document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll('input[name="wispar_theme"]').forEach(radio => {
        radio.addEventListener('click', () => toggleTheme(radio.value));
    });
    var theme = localStorage.getItem('theme') ? localStorage.getItem('theme') : null;
    if (theme) {
        document.getElementById(theme + '_theme').checked = true;
    } else {
        document.getElementById('Ashen Light_theme').checked = true;
    }

    // Home Screen Settings
    recentAddCheck.addEventListener('click', () => updateHomeScreenRows());
    recentRel.addEventListener('click', () => updateHomeScreenRows());
    libraryVisible.addEventListener('click', () => updateHomeScreenRows());
});

function updateHomeScreenRows() {
    const form = document.getElementById("home-screen");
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
                console.log("Successfully Hid Row...");
            } else {
                console.error("Error Hiding Row...", response.statusText);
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