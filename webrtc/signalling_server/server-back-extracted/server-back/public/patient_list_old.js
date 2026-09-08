// patient_list.js - Tier 3 Hardened
// This version adds authentication headers, robust state handling, and clearer UI feedback.

document.addEventListener('DOMContentLoaded', () => {
    const listContainer = document.getElementById('list-container');
    let currentCallState = {}; // Store state per patient: { patientName: 'state' }

    // SVG icons for different platforms, providing a consistent look.
    const platformIcons = {
        ios: `<svg class="platform-icon" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M19.63,16.51a5.63,5.63,0,0,1-2.95-3,5.13,5.13,0,0,1,1.5-4.1,5.32,5.32,0,0,0-4.2-2.1c-1.6,0-3.31,1-4.2,2.5a5.53,5.53,0,0,1-2.4-1.2A5.1,5.1,0,0,0,4.23,12.9a4.41,4.41,0,0,1,2.4,1.1,5.2,5.2,0,0,0-1,3.8,5.85,5.85,0,0,0,5,4.2c.5,0,1,0,1.5-.1a4.34,4.34,0,0,0,3.3-2.1A5.13,5.13,0,0,1,19.63,16.51ZM14.13,4.31a3.53,3.53,0,0,1,2-2,3.34,3.34,0,0,0-2.4,2.2,3.13,3.13,0,0,0-1.6,2.3,3.38,3.38,0,0,1,2-2.5Z"/></svg>`,
        android: `<svg class="platform-icon" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M20.9,15.1l-1-1.7a.5.5,0,0,0-.7-.2l-2.8,1.4A6.45,6.45,0,0,1,12,14a6.45,6.45,0,0,1-4.4-1.8L4.8,13.2a.5.5,0,0,0-.7.2l-1,1.7a.5.5,0,0,0,.2.7L5.8,17a8.4,8.4,0,0,0,12.4,0l2.5-1.2A.5.5,0,0,0,20.9,15.1ZM7.5,10.5A1.5,1.5,0,1,1,9,9,1.5,1.5,0,0,1,7.5,10.5ZM15,9a1.5,1.5,0,1,1,1.5,1.5A1.5,1.5,0,0,1,15,9Z"/></svg>`,
        default: `<i class="fas fa-mobile-alt platform-icon"></i>`
    };

    /**
     * Fetches the patient list from the API and renders the UI.
     */
    async function loadPatients() {
        try {
            // P0 Security: Add the authentication header to the API request.
            const response = await fetch('/api/patients', {
                headers: { 'x-api-key': 'SECRET_DOCTOR_API_KEY' }
            });
            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || `API Error: ${response.status}`);
            }
            const patients = await response.json();
            renderPatients(patients);
        } catch (err) {
            renderError(err.message);
        }
    }

    /**
     * Renders the patient list buttons based on the fetched data.
     */
    function renderPatients(patients) {
        listContainer.innerHTML = ''; // Clear previous content

        if (!patients || patients.length === 0) {
            renderEmptyState();
            return;
        }

        patients.forEach(patient => {
            const btn = document.createElement('button');
            const platform = patient.platform || 'default';

            btn.className = `patient-button ${platform}`;
            btn.dataset.patientName = patient.name;
            btn.dataset.platform = platform;

            btn.innerHTML = `
                ${platformIcons[platform] || platformIcons.default}
                <span class="patient-name">Call ${patient.name}</span>
                <span class="call-status">Available</span>
            `;

            btn.addEventListener('click', () => handleCallPatient(patient.name));
            listContainer.appendChild(btn);
        });
    }

    /**
     * Handles the call patient action by notifying the parent window.
     */
    function handleCallPatient(name) {
        window.parent.postMessage({ type: 'call-patient', name: name }, '*');
    }

    /**
     * Updates a specific button's visual state (e.g., 'calling', 'connected').
     */
    function updateButtonState(patientName, state) {
        const button = document.querySelector(`.patient-button[data-patient-name="${patientName}"]`);
        if (!button) return;

        const statusSpan = button.querySelector('.call-status');
        currentCallState[patientName] = state;

        // Reset classes but preserve platform class
        button.className = `patient-button ${button.dataset.platform}`;

        switch (state) {
            case 'calling':
                button.classList.add('calling');
                statusSpan.textContent = 'Ringing...';
                break;
            case 'connected':
                button.classList.add('connected');
                statusSpan.textContent = 'Connected';
                break;
            case 'idle':
            default:
                statusSpan.textContent = 'Available';
                break;
        }
    }

    /**
     * Renders an informative message when no patients are registered.
     */
    function renderEmptyState() {
        listContainer.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-users"></i>
                <p>No Patients Available</p>
                <small>Registered patients will appear here automatically.</small>
            </div>
        `;
    }

    /**
     * Renders a clear error message if the patient list fails to load.
     */
    function renderError(message) {
        listContainer.innerHTML = `
            <div class="error-state">
                <i class="fas fa-exclamation-triangle"></i>
                <p>Error Loading Patients</p>
                <small>${message}</small>
            </div>
        `;
    }

    /**
     * Listens for messages from the parent window (doctor.js) to control UI states.
     */
    window.addEventListener('message', (event) => {
        const { type, enabled, patientName, state } = event.data;

        if (type === 'set-buttons-enabled') {
            const buttons = document.querySelectorAll('.patient-button');
            buttons.forEach(btn => {
                btn.disabled = !enabled;
                // If buttons are being re-enabled, it means a call ended. Reset all states.
                if (enabled) {
                    updateButtonState(btn.dataset.patientName, 'idle');
                }
            });
        }

        if (type === 'call-state-update') {
            if (patientName && state) {
                updateButtonState(patientName, state);
            }
        }
    });

    /**
     * Refreshes the patient list when the iframe becomes visible again.
     */
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            loadPatients();
        }
    });

    // Initial load and periodic refresh
    loadPatients();
    setInterval(loadPatients, 15000);
});
