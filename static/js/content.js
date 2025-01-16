// Wait for the DOM to load
document.addEventListener("DOMContentLoaded", function () {
    // Find the form by its ID
    const form = document.getElementById("asyncForm");

    // Check if the form exists
    if (form) {
        const inputsAndButtons = form.querySelectorAll("input, button");
        inputsAndButtons.forEach(function (element) {
            if (element.type === 'file') {
                // Replace the file input to clear it
                const newInput = element.cloneNode();
                newInput.value = '';
                element.parentNode.replaceChild(newInput, element);
            }
        });
        // Attach a submit event listener to the form
        form.addEventListener("submit", function (event) {
            event.preventDefault(); // Prevent the default form submission

            const formData = new FormData(form);

            // Disable all input and button elements within the form
            inputsAndButtons.forEach(function (element) {
                element.disabled = true;
            });

            // Send the form data using the Fetch API
            fetch(form.action, {
                method: "POST",
                body: formData,
                credentials: 'include', // Include cookies if needed (e.g., for CSRF tokens)
            })
                .then(function (data) {
                    form.before = "<p>Upload succeeded</p>";
                    inputsAndButtons.forEach(function (element) {
                        element.disabled = false;
                    });
                    window.location.reload();
                })
                .catch(function (error) {
                    form.before = "<output>Upload Failed! Please rety.</output>";
                    console.error("An error occurred:", error);
                    // Re-enable the form elements to allow retry
                    inputsAndButtons.forEach(function (element) {
                        element.disabled = false;
                    });
                });
        });
    } else {
        console.error("Form with ID 'asyncForm' not found.");
    }
});

// Attach event listener to the parent container (library-grid)
document.getElementById('book_settings_content').addEventListener('click', function (e) {
    e.preventDefault();
    // Check if the clicked element is inside an <a> tag
    var clickedBook = e.target.closest('a');

    // If the click was inside a <a> tag (not outside)
    if (clickedBook) {
        var bookId = clickedBook.id;

        // You can perform actions based on the clicked bookId
        console.log("Book clicked:", bookId);

        // Sending the book ID in the body of the request
        fetch('/content/', {
            method: 'DELETE', // DELETE method
            headers: {
                'Content-Type': 'application/json', // Content-Type is set to JSON
                'X-CSRFToken': document.querySelector('[name=csrfmiddlewaretoken]').value // CSRF token for security
            },
            body: JSON.stringify({ bookId: bookId }) // Send the book ID as JSON
        })
            .then(response => {
                if (response.ok) {
                    console.log("Book deleted successfully");
                    clickedBook.remove();
                } else {
                    console.error("Error deleting the book:", response.statusText);
                }
                window.location.reload();
            })
            .catch(error => {
                console.error("Error with the request:", error);
            });
    }
});