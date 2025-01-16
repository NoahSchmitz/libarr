document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll('input[name="wispar_theme"]').forEach(radio => {
        radio.addEventListener('click', () => toggleTheme(radio.value));
    });
    theme = localStorage.getItem('theme') ? localStorage.getItem('theme') : null;
    if (theme) {
        document.getElementById(theme + '_theme').checked = true;
    } else {
        document.getElementById('light_theme').checked = true;
    }
});

export function toggleTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
}