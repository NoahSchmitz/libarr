/**
 * This script handles the tracking of jobs, and allows users to clear jobs from the list.
 */

let selectionMode = false;
let selectedIds = new Set();

document.addEventListener('DOMContentLoaded', () => {
    // Add click event listeners to all clear-job buttons
    const clearButtons = document.querySelectorAll('.clear-job');
    if (clearButtons && clearButtons.length > 0) {
        clearButtons.forEach(button => {
            button.addEventListener('click', async (e) => {
                const jobElement = e.target.closest('.job-item');
                clearJob(jobElement);
            });
        });   
    }

    const multiClearBtn = document.getElementById('multi-clear-btn');
    if (multiClearBtn) {
        multiClearBtn.addEventListener('click', () => {
            clearMultipleJobs(selectedIds);
        })
    }

    const statusSelector = document.getElementById('status-select');
    if (statusSelector) {
        statusSelector.addEventListener('change', () => {
            filterShownJobs(statusSelector.value);
        });
    }

    const selectModeBtn = document.getElementById('select-mode-btn');
    if (selectModeBtn) {
        selectModeBtn.addEventListener('click', handleSelectionToggle);
    }

    const selectAllBtn = document.getElementById('select-all-btn');
    if (selectAllBtn) {
        selectAllBtn.addEventListener('click', selectAll);
    }

    const selectionBoxes = document.getElementsByClassName('actionbox');
    if (selectionBoxes) {
        for (const box of selectionBoxes) {
            box.addEventListener('click', e => {
                if (!selectionMode) return;
                const jobId = box.id.split('-')[1];
                // console.log('JobID: ', jobId);
                const row = document.getElementById(`job-item-${jobId}`);
                // console.log(row);
                selectRow(row);
            });
        }
    }
});

function filterShownJobs(status) {
    let jobRows = document.getElementsByClassName('job-item');
    for (const jobRow of jobRows) {
        // console.log('Selected Status is: ' + status + ': Current row: ' + jobRow.childNodes[7].innerText);
        if (jobRow.childNodes[7].innerText != status && status != 'status') {
            // console.log('Hiding Row!');
            jobRow.classList.add('hidden');
            // Rows that are hidden by filter are definitionally deselected
            // in that they cannot be selected when not visible for ux clarity
            deselectRow(jobRow);
        } else {
            // console.log('Showing Row!');
            jobRow.classList.remove('hidden');
        }
    }
    console.log(selectedIds);
}

function handleSelectionToggle() {
    const jobTable = document.getElementById('job-table');
    const selectModeBtn = document.getElementById('select-mode-btn');
    const selectAll = document.getElementById('select-all-btn');
    const multiClearBtn = document.getElementById('multi-clear-btn');
    selectionMode = !selectionMode;
    jobTable.classList.toggle('selection-mode', selectionMode);
    selectModeBtn.classList.toggle('active', selectionMode);
    selectModeBtn.classList.toggle('cancel');
    selectAll.classList.toggle('active', selectionMode);
    selectAll.innerText = "Select All";
    multiClearBtn.classList.toggle('active');
    // clear previous selections when turning mode off or on
    clearSelection();
}

function selectAll() {
    const selectAllBtn = document.getElementById('select-all-btn');
    let jobRows = document.getElementsByClassName('job-item');
    selectAllBtn.classList.toggle('cancel');
    console.log("Selected: ", Array.from(jobRows).filter(el => window.getComputedStyle(el).display !== 'none').length);

    updateSelectBtnText();
    
    let selectedJobRows = Array.from(jobRows).filter(el => window.getComputedStyle(el).display !== 'none');

    selectedJobRows.forEach(row => {
        selectRow(row);
    });
}

function updateSelectBtnText() {
    const selectAllBtn = document.getElementById('select-all-btn');
    let jobRows = document.getElementsByClassName('job-item');
    if (Array.from(selectedIds).length === 0) {
        selectAllBtn.innerText = "Select All";
        selectAllBtn.classList.remove('select-none');
        selectAllBtn.classList.remove('inverse-text');
        selectAllBtn.classList.add('select-all');
    } else if (Array.from(selectedIds).length === jobRows.length) {
        selectAllBtn.innerText = "Select None";
        selectAllBtn.classList.remove('inverse-text');
        selectAllBtn.classList.remove('select-all');
        selectAllBtn.classList.add('select-none');
    } else {
        selectAllBtn.innerText = "Select Inverse";
        selectAllBtn.classList.remove('select-all');
        selectAllBtn.classList.remove('select-none');
        selectAllBtn.classList.add('inverse-text');
    }
}

function clearSelection() {
    let jobRows = document.getElementsByClassName('job-item');
    selectedIds.clear();
    for (const row of jobRows) {
        deselectRow(row);
    }
}
// Explicitly deselct a selected row
function deselectRow(row) {
    row.classList.remove('selected');
    row.querySelector('.select-checkbox').checked = false;
    selectedIds.delete(row.id);
    updateClearBtnStatus();
    updateSelectBtnText();
}
// Toggle the selection of the given row.
function selectRow(row) {
    const cb = row.querySelector('.select-checkbox');
    cb.checked = !cb.checked;
    row.classList.toggle('selected', cb.checked);

    const id = row.id;
    if (cb.checked) selectedIds.add(id);
    else selectedIds.delete(id);
    console.log(selectedIds);

    updateClearBtnStatus();
    updateSelectBtnText();
}

function updateClearBtnStatus() {
    const multiClearBtn = document.getElementById('multi-clear-btn');
    if (Array.from(selectedIds).length > 0) {
        multiClearBtn.disabled = false;
    }

    if (Array.from(selectedIds).length === 0) {
        multiClearBtn.disabled = true;
    }
}

async function clearJob(jobElement) {
    const jobId = jobElement.id.split('-')[2];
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
            if (jobElement) {
                jobElement.remove();
            }
        } else {
            console.error('Failed to delete job');
        }
    } catch (error) {
        console.error('Error deleting job:', error);
    }
    clearSelection();
    updateClearBtnStatus();
    updateSelectBtnText();
}

function clearMultipleJobs(jobsIds) {
    for (const jobId of jobsIds) {
        const jobRow = document.getElementById(jobId)
        clearJob(jobRow);
    }
}