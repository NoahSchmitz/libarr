/**
 * This script handles the tracking of jobs, and allows users to clear jobs from the list.
 */

document.addEventListener('DOMContentLoaded', () => {
    // Add click event listeners to all clear-job buttons
    document.querySelectorAll('.clear-job').forEach(button => {
        button.addEventListener('click', async (e) => {
            const jobId = e.target.getAttribute('data-job-id');

            try {
                const response = await fetch(`/jobs/clear/${jobId}/`, {
                    method: 'DELETE',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-CSRFToken': document.querySelector('[name=csrfmiddlewaretoken]').value
                    }
                });

                if (response.ok) {
                    // Remove the job element from the DOM if deletion was successful
                    const jobElement = e.target.closest('.job-item');
                    if (jobElement) {
                        jobElement.remove();
                    }
                    window.location.reload();
                } else {
                    console.error('Failed to delete job');
                }
            } catch (error) {
                console.error('Error deleting job:', error);
            }
        });
    });
});