const currentTheme = localStorage.getItem('theme') ? localStorage.getItem('theme') : null;
try{
    if (currentTheme) {
    document.documentElement.setAttribute('data-theme', currentTheme);

    if(currentTheme === 'light'){
        document.getElementById('light_theme').checked = true;
    }
    else if (currentTheme === 'dark') {
        document.getElementById('dark_theme').checked = true;
    }
    else if (currentTheme === 'violet') {
        document.getElementById('violet_theme').checked = true;
    }
    else if (currentTheme === 'grey') {
        document.getElementById('grey_theme').checked = true;
    }
    else if (currentTheme === 'aqua') {
        document.getElementById('aqua_theme').checked = true;
    }
    else if (currentTheme === 'forest') {
        document.getElementById('forest_theme').checked = true;
    }
    }
    else
    {
        document.getElementById('light_theme').checked = true;
    }
}
catch (e){
    console.log(e);
}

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
        localStorage.setItem('theme', 'dark'); 
    }
    else if(theme === 'light')
    {
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.setItem('theme', 'light'); 
    }
    else if(theme === 'violet')
    {
        document.documentElement.setAttribute('data-theme', 'violet');
        localStorage.setItem('theme', 'violet'); 
    }
    else if(theme === 'grey')
    {
        document.documentElement.setAttribute('data-theme', 'grey');
        localStorage.setItem('theme', 'grey');
    }
    else if(theme === 'aqua')
    {
        document.documentElement.setAttribute('data-theme', 'aqua');
        localStorage.setItem('theme', 'aqua');
    }
    else if(theme === 'forest')
    {
        document.documentElement.setAttribute('data-theme', 'forest');
        localStorage.setItem('theme', 'forest');
    }
}

// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function() {
    // Find the form by its ID
    const form = document.getElementById("asyncForm");

    // Check if the form exists
    if (form) {
        // Attach a submit event listener to the form
        form.addEventListener("submit", function(event) {
            event.preventDefault(); // Prevent the default form submission

            const formData = new FormData(form);

            // Disable all input and button elements within the form
            const inputsAndButtons = form.querySelectorAll("input, button");
            inputsAndButtons.forEach(function(element) {
                element.disabled = true;
            });

            // Send the form data using the Fetch API
            fetch(form.action, {
                method: "POST",
                body: formData,
                credentials: 'include', // Include cookies if needed (e.g., for CSRF tokens)
            })
            .then(function(data) {
                form.before = "<p>Upload succeeded</p>";
                inputsAndButtons.forEach(function(element) {
                    element.disabled = false;
                    if (element.type ==='file'){
                        // Replace the file input to clear it
                        const newInput = element.cloneNode();
                        newInput.value = '';
                        element.parentNode.replaceChild(newInput, element);
                    }
                });
            })
            .catch(function(error) {
                form.before = "<output>Upload Failed! Please rety.</output>";
                console.error("An error occurred:", error);
                // Re-enable the form elements to allow retry
                inputsAndButtons.forEach(function(element) {
                    element.disabled = false;
                });
            });
        });
    } else {
        console.error("Form with ID 'asyncForm' not found.");
    }
});