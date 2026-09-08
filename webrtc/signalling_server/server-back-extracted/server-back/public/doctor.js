// R365 Doctor Dashboard JavaScript - Tier 4 Super Robust

document.addEventListener('DOMContentLoaded', () => {
    console.log('[Doctor] DOM content loaded. Initializing dashboard.');

    // --- UI References ---
    const patientListFrame = document.getElementById('patient-list-frame');
    const statusList = document.getElementById('status-list');
    const signalingUsersList = document.getElementById('signaling-users');
    const hangupBtn = document.getElementById('hangupBtn');
    const localVideo = document.getElementById('localVideo');
    const remoteVideo = document.getElementById('remoteVideo');
    const connectionStatus = document.getElementById('connection-status');
    const callStatusText = document.querySelector('#call-status .status-text');
    const toggleMuteBtn = document.getElementById('toggleMute');
    const toggleVideoBtn = document.getElementById('toggleVideo');

    // --- State Management ---
    let pc;
    let localStream;
    let patientBeingCalled = null;
    let webRTCConfig = {};
    let callTimeout;
    let heartbeatInterval;
    let socket;

    // --- Logging and UI Helpers ---
    function logEvent(msg, type = 'info', errorObj = null) {
        const li = document.createElement('li');
        const timestamp = new Date().toLocaleTimeString();
        let icon = '';
        switch (type) {
            case 'success': icon = '<i class="fas fa-check-circle" style="color: #10b981;"></i>'; break;
            case 'error': icon = '<i class="fas fa-exclamation-circle" style="color: #ef4444;"></i>'; break;
            case 'warn': icon = '<i class="fas fa-exclamation-triangle" style="color: #f59e0b;"></i>'; break;
            default: icon = '<i class="fas fa-info-circle" style="color: #64748b;"></i>'; break;
        }
        li.innerHTML = `${icon} [${timestamp}] ${msg}`;
        if (errorObj) {
            const errorText = errorObj.message ? errorObj.message : JSON.stringify(errorObj);
            li.innerHTML += `<div style="font-size: 0.8em; color: #ef4444; white-space: pre-wrap; word-break: break-all;">${errorText}</div>`;
        }
        statusList.appendChild(li);
        statusList.scrollTop = statusList.scrollHeight;
        if (statusList.children.length > 100) statusList.removeChild(statusList.firstChild);
    }

    function updateConnectionStatus(status) { if (connectionStatus) connectionStatus.className = 'status-indicator ' + status; }
    function updateCallStatus(status) { if (callStatusText) callStatusText.textContent = status; }
    
    // --- Core Application Logic ---

    /**
     * Resets all call-related state to idle. This is idempotent and safe to call multiple times.
     * This is the most critical function for ensuring back-to-back calls work reliably.
     */
    function resetCallState(reason) {
        logEvent(`[State] Performing full state reset. Reason: ${reason}`, 'warn');
        //clearTimeout(callTimeout);

        if (pc) {
            logEvent('[State] Closing existing RTCPeerConnection.');
            pc.oniceconnectionstatechange = null;
            pc.ontrack = null;
            pc.onicecandidate = null;
            pc.close();
            pc = null;
        }

        // Do NOT stop the preemptively acquired localStream tracks here, only if a call was active.
        // The preemptive stream is managed separately.
        
        remoteVideo.srcObject = null;

        hangupBtn.disabled = true;
        updateCallStatus('Ready for calls');
        
        if (patientBeingCalled) {
            updatePatientCallState(patientBeingCalled, 'idle');
            patientBeingCalled = null;
        }
        
        setPatientButtonsEnabled(true);
        logEvent('[State] ✅ Doctor-side state reset complete.');
    }

    /**
     * Main initialization function.
     */
    async function initialize() {
        logEvent('[Init] Initializing Doctor Dashboard...');
        initializeMediaControls();
        updateConnectionStatus('disconnected');
        resetCallState('Initial page load');

        await fetchWebRTCConfig();
        await preemptivelyAcquireMedia(); // Makes call startup faster
        setupSignaling();
    }

    /**
     * Fetches WebRTC config from the server.
     */
    async function fetchWebRTCConfig() {
        try {
            logEvent('[Init] Fetching WebRTC configuration...');
            const response = await fetch('/api/webrtc-config', {
                headers: { 'x-api-key': 'SECRET_DOCTOR_API_KEY' }
            });
            if (!response.ok) throw new Error(`API Error ${response.status}`);
            webRTCConfig = await response.json();
            logEvent('[Init] ✅ WebRTC configuration loaded.', 'success');
        } catch (error) {
            logEvent('[Init] ❌ Failed to fetch WebRTC configuration', 'error', error);
            updateCallStatus('Configuration Error');
        }
    }

    /**
     * Acquires camera/mic access on page load to speed up call initiation.
     */
    async function preemptivelyAcquireMedia() {
        logEvent('[Media] Attempting to preemptively acquire media stream...');
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            localStream = stream;
            localVideo.srcObject = stream;
            logEvent('[Media] ✅ Preemptive media stream acquired successfully.', 'success');
        } catch (err) {
            logEvent('[Media] ❌ Failed to acquire media preemptively. Will try again at call time.', 'error', err);
            handleMediaError(err, 'preemptive');
        }
    }

    function handleMediaError(err, context) {
        let errorMessage = `An unknown error occurred while accessing media devices during ${context} acquisition.`;
        if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
            errorMessage = 'Camera/Microphone not found on this device.';
        } else if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
            errorMessage = 'Camera/Microphone access was denied. Please enable permissions in your browser settings.';
        } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
            errorMessage = 'Hardware is in use by another application (e.g., Zoom, Teams).';
        }
        logEvent(errorMessage, 'error', err);
        updateCallStatus('Media Error');
    }

    /**
     * Sets up the Socket.IO connection and all event handlers.
     */
    function setupSignaling() {
        logEvent('[Signaling] Setting up signaling connection...');
        socket = io({ transports: ['websocket'], secure: true });

        socket.on('connect', () => {
            logEvent('[Signaling] ✅ Connected to signaling server.', 'success');
            updateConnectionStatus('connected');
            socket.emit('join', { username: 'doctor', role: 'doctor' });
            startHeartbeat(socket);
        });

        socket.on('disconnect', () => {
            logEvent('[Signaling] ❌ Disconnected from signaling server.', 'error');
            updateConnectionStatus('disconnected');
            stopHeartbeat();
            resetCallState('Signaling server disconnected');
        });

        socket.on('connect_error', (error) => logEvent('[Signaling] ❌ Connection error', 'error', error));
        
        socket.on('user-list', (users) => {
            signalingUsersList.innerHTML = users.map(user => `<li><i class="fas fa-user"></i> ${user}</li>`).join('');
        });

        socket.on('call-user', (data) => handleIncomingOffer(data));

        socket.on('ice-candidate', async ({ candidate }) => {
            if (pc && candidate) {
                logEvent('[WebRTC] Received ICE candidate from patient.');
                try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); }
                catch (err) { logEvent('[WebRTC] ❌ Error adding received ICE candidate', 'error', err); }
            }
        });

        socket.on('call-declined', ({ from }) => {
            if (from !== patientBeingCalled) return;
            logEvent(`[Flow] Call declined by ${from}.`, 'warn');
            resetCallState(`Call declined by ${from}.`);
        });

        socket.on('call-ended', () => resetCallState('Call ended by patient'));
    }

    /**
     * Handles the 'call-user' event from a patient.
     */
    async function handleIncomingOffer({ from, offer }) {
        if (from !== patientBeingCalled) {
            return logEvent(`[Flow] ⚠️ Received call from unexpected user: ${from}. Expected: ${patientBeingCalled}. Ignoring.`, 'warn');
        }
        
       // clearTimeout(callTimeout);
        logEvent(`[Flow] 📞 Incoming WebRTC handshake from ${from}. Answering...`);
        updateCallStatus(`Connecting to ${from}...`);

        try {
            // Ensure we have a media stream, trying again if preemptive failed
            if (!localStream) {
                logEvent('[Media] Preemptive media failed, acquiring stream now...');
                await preemptivelyAcquireMedia();
                if (!localStream) throw new Error("Could not acquire media stream for call.");
            }
            
            pc = new RTCPeerConnection({ iceServers: webRTCConfig.iceServers });
            setupPeerConnectionListeners(from, socket);
            localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
            
            logEvent('[WebRTC] Setting remote description from offer.');
            await pc.setRemoteDescription(new RTCSessionDescription(offer));
            
            logEvent('[WebRTC] Creating answer.');
            const answer = await pc.createAnswer();
            
            logEvent('[WebRTC] Setting local description to answer.');
            await pc.setLocalDescription(answer);

            logEvent(`[Signaling] Emitting 'call-answered' to ${from}.`);
            socket.emit('call-answered', { to: from, answer });

            logEvent('[WebRTC] ✅ Answer process complete.', 'success');
        } catch (err) {
            logEvent('[WebRTC] ❌ Error during call answer process', 'error', err);
            resetCallState('Failed to answer the call.');
        }
    }

    /**
     * This is the entry point for starting a call from the UI.
     */
    async function initiateCall(patientName) {
        logEvent(`[Flow] ===== Initiating New Call to ${patientName} =====`, 'info');
        
        // --- SUPER ROBUSTNESS FIX ---
        // This ensures any previous call state is completely gone before starting a new one.
        resetCallState(`New call initiated to ${patientName}`);

        patientBeingCalled = patientName;
        logEvent(`[Flow] Calling ${patientName}... Sending Push Notification.`);
        updateCallStatus(`Calling ${patientName}...`);
        updatePatientCallState(patientName, 'calling');
        setPatientButtonsEnabled(false); // Disable all buttons

        try {
            logEvent(`[API] Sending push request to server for ${patientBeingCalled}`);
            const res = await fetch(`/api/sendPush/${patientBeingCalled}`, {
                headers: { 'x-api-key': 'SECRET_DOCTOR_API_KEY' }
            });
            if (!res.ok) {
                const errorData = await res.json();
                throw new Error(errorData.error || `API Error ${res.status}`);
            }
            
            logEvent(`[Flow] 📬 Push sent to ${patientName}. Waiting for them to connect...`, 'success');
            updateCallStatus(`Ringing ${patientName}...`);

            callTimeout = setTimeout(() => {
                logEvent(`[Flow] ⏰ Call to ${patientName} timed out after 30 seconds.`, 'error');
                resetCallState('Patient did not answer in time.');
            }, 90000);

        } catch (err) {        
            logEvent(`[API] ❌ Push request failed: ${err.message}`, 'error');
            resetCallState('Push notification failed');
        }
    }

    /**
     * Sets up all listeners for the RTCPeerConnection object.
     */
    function setupPeerConnectionListeners(targetName, socket) {
        pc.oniceconnectionstatechange = () => {
            logEvent(`[WebRTC] ICE state changed to: ${pc.iceConnectionstate}`);
            switch(pc.iceConnectionState) {
                case 'connected':
                case 'completed':
                    updateCallStatus(`Connected to ${targetName}`);
                    updatePatientCallState(targetName, 'connected');
                    hangupBtn.disabled = false;
                    break;
                case 'failed':
                    resetCallState('ICE connection failed');
                    break;
                case 'disconnected':
                    logEvent('[WebRTC] ICE disconnected. Waiting for potential auto-reconnection...', 'warn');
                    break;
                case 'closed':
                    logEvent('[WebRTC] ICE connection closed.', 'warn');
                    break;
            }
        };
        pc.ontrack = (event) => {
            logEvent('[WebRTC] 📶 Remote video track received. Call is live!', 'success');
            if (remoteVideo.srcObject !== event.streams[0]) {
                remoteVideo.srcObject = event.streams[0];
            }
        };
        pc.onicecandidate = ({ candidate }) => {
            if (candidate) {
                logEvent('[WebRTC] Generated new ICE candidate. Sending to patient.');
                socket.emit('ice-candidate', { to: targetName, candidate });
            }
        };
    }

    // --- Media and UI Controls ---
    function initializeMediaControls() {
        toggleMuteBtn?.addEventListener('click', toggleAudio);
        toggleVideoBtn?.addEventListener('click', toggleVideo);
        hangupBtn.addEventListener('click', () => resetCallState('Call ended by doctor'));
    }

    function toggleAudio() {
        if (!localStream) return;
        const audioTrack = localStream.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            logEvent(`[Media] Audio ${audioTrack.enabled ? 'unmuted' : 'muted'}.`);
            toggleMuteBtn.querySelector('i').className = audioTrack.enabled ? 'fas fa-microphone' : 'fas fa-microphone-slash';
            toggleMuteBtn.classList.toggle('muted', !audioTrack.enabled);
        }
    }

    function toggleVideo() {
        if (!localStream) return;
        const videoTrack = localStream.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.enabled = !videoTrack.enabled;
            logEvent(`[Media] Video ${videoTrack.enabled ? 'enabled' : 'disabled'}.`);
            toggleVideoBtn.querySelector('i').className = videoTrack.enabled ? 'fas fa-video' : 'fas fa-video-slash';
            toggleVideoBtn.classList.toggle('muted', !videoTrack.enabled);
        }
    }

    // --- Heartbeat and iframe Communication ---
    function startHeartbeat(socket) {
        stopHeartbeat();
        heartbeatInterval = setInterval(() => {
            if (socket.connected) socket.emit('heartbeat');
        }, 20000);
    }

    function stopHeartbeat() {
        clearInterval(heartbeatInterval);
    }
    
    function setPatientButtonsEnabled(enabled) {
        logEvent(`[UI] Setting patient buttons enabled state to: ${enabled}`);
        patientListFrame?.contentWindow?.postMessage({ type: 'set-buttons-enabled', enabled }, '*');
    }
    function updatePatientCallState(patientName, state) {
        logEvent(`[UI] Updating patient '${patientName}' call state to: ${state}`);
        patientListFrame?.contentWindow?.postMessage({ type: 'call-state-update', patientName, state }, '*');
    }

    // --- Lifecycle Event Handlers ---
    window.addEventListener('message', (event) => {
        if (event.data?.type === 'call-patient') {
            logEvent(`[UI] Received 'call-patient' message from iframe for: ${event.data.name}`);
            initiateCall(event.data.name);
        }
    });

    window.addEventListener('beforeunload', () => {
        logEvent('[Lifecycle] Page unloading. Cleaning up everything.');
        if (socket?.connected) socket.disconnect();
        resetCallState('Page unloading');
    });

    // --- Start the application ---
    initialize();
});
