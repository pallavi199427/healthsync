function reportLocalVideoAutoplay(phase, extra = {}) {
      try {
        notifyNative('local_video_autoplay', {
          phase,
          timestamp: Date.now(),
          documentHidden: typeof document !== 'undefined' ? document.hidden : null,
          visibilityState: typeof document !== 'undefined' ? document.visibilityState : null,
          ...extra
        });
      } catch (err) {
        console.error('local_video_autoplay notify failed', err);
      }
    }

    function reportRemoteVideoAutoplay(phase, extra = {}) {
      try {
        notifyNative('remote_video_autoplay', {
          phase,
          timestamp: Date.now(),
          documentHidden: typeof document !== 'undefined' ? document.hidden : null,
          visibilityState: typeof document !== 'undefined' ? document.visibilityState : null,
          ...extra
        });
      } catch (err) {
        console.error('remote_video_autoplay notify failed', err);
      }
    }

    function notifyRemotePlaybackAttempt(trigger) {
      const remoteVideo = document.getElementById('remoteVideo');
      notifyNative('attempt_remote_playback', {
        trigger,
        timestamp: Date.now(),
        documentHidden: typeof document !== 'undefined' ? document.hidden : null,
        visibilityState: typeof document !== 'undefined' ? document.visibilityState : null,
        hasSrcObject: remoteVideo ? !!remoteVideo.srcObject : null,
        readyState: remoteVideo ? remoteVideo.readyState : null,
        muted: remoteVideo ? remoteVideo.muted : null,
        playbackState: remoteVideo ? {
          paused: remoteVideo.paused,
          currentTime: remoteVideo.currentTime
        } : null
      });
    }

    function resumeDeferredAutoplay(source = 'visibilitychange') {
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }

      if (deferredLocalAutoplayTrigger) {
        const trigger = deferredLocalAutoplayTrigger;
        deferredLocalAutoplayTrigger = null;
        playLocalVideoElement(`${trigger}_${source}`, { allowDefer: false });
      }

      if (deferredRemoteAutoplayTrigger) {
        const trigger = deferredRemoteAutoplayTrigger;
        deferredRemoteAutoplayTrigger = null;
        attemptRemoteVideoPlayback(`${trigger}_${source}`, { allowDefer: false });
      }
    }

    function userExpectsRemoteAudioMuted() {
      return !isSpeakerOn;
    }

    function syncRemoteAudioMuteState(trigger = 'unknown') {
      const remoteVideo = document.getElementById('remoteVideo');
      if (!remoteVideo) {
        return;
      }
      const shouldMute = userExpectsRemoteAudioMuted();
      if (remoteVideo.muted !== shouldMute) {
        debugVideo('REMOTE_AUDIO_MUTE_STATE_SYNC', {
          trigger,
          shouldMute,
          previousState: remoteVideo.muted
        });
      }
      remoteVideo.muted = shouldMute;
    }

    function toggleMicrophone() {
      if (!localStream) {
        showToast('No audio stream available', 'error', 3000);
        return;
      }

      const audioTracks = localStream.getAudioTracks();
      if (audioTracks.length === 0) {
        showToast('No microphone found', 'error', 3000);
        return;
      }

      isMicMuted = !isMicMuted;
      audioTracks.forEach(track => {
        track.enabled = !isMicMuted;
      });

      const micBtn = document.getElementById('toggleMicBtn');
      const micIcon = document.getElementById('micIcon');

      if (isMicMuted) {
        micBtn.classList.add('muted');
        micIcon.textContent = '🔇';
        showToast('Microphone muted', 'info', 2000);
        log('Microphone muted by user', 'info');
      } else {
        micBtn.classList.remove('muted');
        micIcon.textContent = '🎤';
        showToast('Microphone unmuted', 'success', 2000);
        log('Microphone unmuted by user', 'info');
      }

      notifyNative('mic_toggled', { muted: isMicMuted });
    }

    function toggleCamera() {
      if (!localStream) {
        showToast('No video stream available', 'error', 3000);
        return;
      }

      const videoTracks = localStream.getVideoTracks();
      if (videoTracks.length === 0) {
        showToast('No camera found', 'error', 3000);
        return;
      }

      isCameraOff = !isCameraOff;
      videoTracks.forEach(track => {
        track.enabled = !isCameraOff;
      });

      const cameraBtn = document.getElementById('toggleCameraBtn');
      const cameraIcon = document.getElementById('cameraIcon');

      if (isCameraOff) {
        cameraBtn.classList.add('camera-off');
        cameraIcon.textContent = '📷';
        showToast('Camera turned off', 'info', 2000);
        log('Camera turned off by user', 'info');
      } else {
        cameraBtn.classList.remove('camera-off');
        cameraIcon.textContent = '📹';
        showToast('Camera turned on', 'success', 2000);
        log('Camera turned on by user', 'info');
      }

      notifyNative('camera_toggled', { off: isCameraOff });
    }

    function toggleSpeaker() {
      isSpeakerOn = !isSpeakerOn;
      const speakerBtn = document.getElementById('toggleSpeakerBtn');
      const speakerIcon = document.getElementById('speakerIcon');

      if (speakerBtn && speakerIcon) {
        if (isSpeakerOn) {
          speakerBtn.classList.remove('muted');
          speakerIcon.textContent = '??';
        } else {
          speakerBtn.classList.add('muted');
          speakerIcon.textContent = '??';
        }
      }

      notifyNative('toggle_speaker', { enabled: isSpeakerOn });
      syncRemoteAudioMuteState('speaker_toggle');
      showToast(isSpeakerOn ? 'Audio routed to speaker' : 'Speaker disabled', 'info', 2000);
      updateMainControlIcons();
    }

    // ========================================================================
    // REMOTE PLACEHOLDER & CONNECTION UX
    // ========================================================================
    function showRemotePlaceholder(message = 'Connecting...') {
      if (!remotePlaceholder || !remotePlaceholderText) { return; }
      remotePlaceholderText.textContent = message;
      remotePlaceholder.classList.remove('hidden');
    }

    function hideRemotePlaceholder() {
      if (!remotePlaceholder) { return; }
      remotePlaceholder.classList.add('hidden');
    }

    function resetPIPInlinePosition(pipContainer) {
      if (!pipContainer) { return; }
      pipContainer.style.left = '';
      pipContainer.style.right = '';
      pipContainer.style.top = '';
      pipContainer.style.bottom = '';
      pipContainer.style.transition = '';
    }

    function enterLocalPreviewMode() {
      const pipContainer = document.getElementById('pipContainer');
      if (!pipContainer) { return; }
      previewModeActive = true;
      resetPIPInlinePosition(pipContainer);
      pipContainer.classList.add('preview-fullscreen');
      pipContainer.setAttribute('data-preview-active', 'true');
    }

    function exitLocalPreviewMode() {
      if (!previewModeActive) { return; }
      previewModeActive = false;
      const pipContainer = document.getElementById('pipContainer');
      if (!pipContainer) { return; }
      pipContainer.classList.remove('preview-fullscreen');
      pipContainer.removeAttribute('data-preview-active');
      // Ensure we snap to the default corner after transition ends
      requestAnimationFrame(() => {
        snapPIPToCorner(pipContainer);
      });
    }

    function revealRemoteVideoStage() {
      const remoteVideo = document.getElementById('remoteVideo');
      if (remoteVideo) {
        remoteVideo.classList.add('remote-visible');
      }
      exitLocalPreviewMode();
    }

    function handleConnectionStateChange() {
      if (!pc) { return; }
      const state = pc.connectionState;
      log(`Connection state: ${state}`, 'info');
      if (state === 'disconnected' || state === 'failed') {
        showRemotePlaceholder('Reconnecting…');
      } else if (state === 'connected' && remoteVideoStarted) {
        hideRemotePlaceholder();
      }
    }

    // ========================================================================
    // FREEZE FRAME SYSTEM (WhatsApp-Style)
    // ========================================================================

    /**
     * Start capturing video frames periodically
     * Only captures when video quality is good (RTT < 150ms)
     */
    function startFrameCapture() {
      if (freezeFrameInterval) return;

      const remoteVideo = document.getElementById('remoteVideo');
      const canvas = document.getElementById('freezeCanvas');
      const ctx = canvas.getContext('2d');

      freezeFrameInterval = setInterval(() => {
        // Only capture if video is playing and not degraded
        if (remoteVideo.videoWidth > 0 && remoteVideo.videoHeight > 0 &&
            !isVideoFrozen && remoteVideo.readyState >= 2) {

          // Set canvas size to match video
          canvas.width = remoteVideo.videoWidth;
          canvas.height = remoteVideo.videoHeight;

          try {
            // Draw current frame to canvas
            ctx.drawImage(remoteVideo, 0, 0, canvas.width, canvas.height);
            // Save as data URL (JPEG 70% quality for performance)
            lastGoodFrame = canvas.toDataURL('image/jpeg', 0.7);
          } catch (error) {
            console.error('Frame capture error:', error);
          }
        }
      }, 500); // Capture every 500ms

      log('🎥 Frame capture started', 'info');
    }

    function stopFrameCapture() {
      if (freezeFrameInterval) {
        clearInterval(freezeFrameInterval);
        freezeFrameInterval = null;
        log('🎥 Frame capture stopped', 'info');
      }
    }

    /**
     * Show freeze frame overlay with blur + spinner
     */
    function showFreezeFrame() {
      if (isVideoFrozen) return;

      const freezeOverlay = document.getElementById('freezeOverlay');
      const remoteVideo = document.getElementById('remoteVideo');

      // Set last good frame as blurred background (if available)
      if (lastGoodFrame) {
        freezeOverlay.style.backgroundImage = `url(${lastGoodFrame})`;
      } else {
        // No frame captured yet - use dark background
        freezeOverlay.style.backgroundImage = 'none';
        freezeOverlay.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
      }

      freezeOverlay.style.display = 'flex';

      // Dim the actual video (keep playing for when it recovers)
      remoteVideo.style.opacity = '0.1';

      isVideoFrozen = true;
      log('❄️ Freeze frame shown (network degraded)', 'warning');
    }

    /**
     * Hide freeze frame and resume live video
     */
    function hideFreezeFrame() {
      if (!isVideoFrozen) return;

      const freezeOverlay = document.getElementById('freezeOverlay');
      const remoteVideo = document.getElementById('remoteVideo');

      freezeOverlay.style.display = 'none';
      remoteVideo.style.opacity = '1';

      isVideoFrozen = false;
      log('✅ Live video resumed', 'success');
    }

    /**
     * Monitor remote video track health
     */
    

// WHATSAPP-STYLE FEATURES - JavaScript Integration
    // ========================================================================

    // SVG Icons Object
    const SVG_ICONS = {
      micOn: `<path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/><path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>`,
      micOff: `<path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/>`,
      cameraOn: `<path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/>`,
      cameraOff: `<path d="M21 6.5l-4 4V7c0-.55-.45-1-1-1H9.82L21 17.18V6.5zM3.27 2L2 3.27 4.73 6H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.21 0 .39-.08.54-.18L19.73 21 21 19.73 3.27 2z"/>`,
      speakerOn: `<path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v8.06c1.48-.74 2.5-2.28 2.5-4.03z"/><path d="M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>`,
      speakerOff: `<path d="M19 5.27L17.73 4 14 7.73V4l-5 5H4v6h4l5 5v-4.73l3.73 3.73L19 18.73 7.27 7z"/>`
    };

    // Main control bar toggle functions (sync with PIP controls)
    function toggleMicrophoneMain() {
      toggleMicrophone(); // Call existing function
      updateMainControlIcons();
    }

    function toggleCameraMain() {
      toggleCamera(); // Call existing function
      updateMainControlIcons();
    }

    function toggleSpeakerMain() {
      toggleSpeaker();
      updateMainControlIcons();
    }

    function updateMainControlIcons() {
      const micBtn = document.getElementById('micBtn');
      const cameraBtn = document.getElementById('cameraBtn');
      const speakerBtnMain = document.getElementById('speakerBtn');
      const micIcon = document.getElementById('micIcon');
      const cameraIcon = document.getElementById('cameraIcon');
      const speakerIconMain = document.getElementById('speakerIconMain');

      if (micBtn && micIcon) {
        if (isMicMuted) {
          micBtn.classList.add('muted');
          micIcon.innerHTML = SVG_ICONS.micOff;
        } else {
          micBtn.classList.remove('muted');
          micIcon.innerHTML = SVG_ICONS.micOn;
        }
      }

      if (cameraBtn && cameraIcon) {
        if (isCameraOff) {
          cameraBtn.classList.add('camera-off');
          cameraIcon.innerHTML = SVG_ICONS.cameraOff;
        } else {
          cameraBtn.classList.remove('camera-off');
          cameraIcon.innerHTML = SVG_ICONS.cameraOn;
        }
      }

      if (speakerBtnMain && speakerIconMain) {
        if (isSpeakerOn) {
          speakerBtnMain.classList.remove('muted');
          speakerIconMain.innerHTML = SVG_ICONS.speakerOn;
        } else {
          speakerBtnMain.classList.add('muted');
          speakerIconMain.innerHTML = SVG_ICONS.speakerOff;
        }
      }
    }

    // ========================================================================
    // 

// DRAGGABLE PIP - WhatsApp Style
    // ========================================================================
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let pipStartX = 0;
    let pipStartY = 0;

    function initDraggablePIP() {
      const pipContainer = document.getElementById('pipContainer');
      if (!pipContainer) {
        log('PIP container not found, skipping drag init', 'warn');
        return;
      }

      // Touch events for mobile
      pipContainer.addEventListener('touchstart', handlePIPDragStart, { passive: false });
      document.addEventListener('touchmove', handlePIPDragMove, { passive: false });
      document.addEventListener('touchend', handlePIPDragEnd);

      // Mouse events for desktop testing
      pipContainer.addEventListener('mousedown', handlePIPDragStart);
      document.addEventListener('mousemove', handlePIPDragMove);
      document.addEventListener('mouseup', handlePIPDragEnd);

      log('Draggable PIP initialized', 'success');
    }

    function handlePIPDragStart(e) {
      const pipContainer = document.getElementById('pipContainer');
      if (!pipContainer) return;
      if (pipContainer.classList.contains('preview-fullscreen')) {
        return;
      }

      isDragging = true;

      const touch = e.touches ? e.touches[0] : e;
      dragStartX = touch.clientX;
      dragStartY = touch.clientY;

      const rect = pipContainer.getBoundingClientRect();
      pipStartX = rect.left;
      pipStartY = rect.top;

      pipContainer.style.transition = 'none';
      pipContainer.style.cursor = 'grabbing';

      e.preventDefault();
    }

    function handlePIPDragMove(e) {
      if (!isDragging) return;

      const pipContainer = document.getElementById('pipContainer');
      if (!pipContainer) return;

      const touch = e.touches ? e.touches[0] : e;
      const deltaX = touch.clientX - dragStartX;
      const deltaY = touch.clientY - dragStartY;

      const newX = pipStartX + deltaX;
      const newY = pipStartY + deltaY;

      pipContainer.style.left = newX + 'px';
      pipContainer.style.top = newY + 'px';
      pipContainer.style.right = 'auto';
      pipContainer.style.bottom = 'auto';

      e.preventDefault();
    }

    function handlePIPDragEnd(e) {
      if (!isDragging) return;

      isDragging = false;

      const pipContainer = document.getElementById('pipContainer');
      if (!pipContainer) return;

      pipContainer.style.cursor = 'grab';

      // Snap to nearest corner
      snapPIPToCorner(pipContainer);
    }

    function snapPIPToCorner(pipContainer) {
      const rect = pipContainer.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const snapToRight = centerX > viewportWidth / 2;
      const snapToBottom = centerY > viewportHeight / 2;

      // Animate to corner
      pipContainer.style.transition = 'all 300ms cubic-bezier(0.4, 0, 0.2, 1)';
      pipContainer.style.left = 'auto';
      pipContainer.style.top = 'auto';

      if (snapToRight && snapToBottom) {
        // Bottom-right (default)
        pipContainer.style.right = '16px';
        pipContainer.style.bottom = '120px';
      } else if (snapToRight && !snapToBottom) {
        // Top-right
        pipContainer.style.right = '16px';
        pipContainer.style.top = '80px';
        pipContainer.style.bottom = 'auto';
      } else if (!snapToRight && snapToBottom) {
        // Bottom-left
        pipContainer.style.left = '16px';
        pipContainer.style.right = 'auto';
        pipContainer.style.bottom = '120px';
      } else {
        // Top-left
        pipContainer.style.left = '16px';
        pipContainer.style.right = 'auto';
        pipContainer.style.top = '80px';
        pipContainer.style.bottom = 'auto';
      }

      // Remove inline transition after animation
      setTimeout(() => {
        pipContainer.style.transition = '';
      }, 300);
    }

    // ========================================================================
    // 

// SWITCH CAMERA - Mobile Only
    // ========================================================================
    let currentFacingMode = 'user';
    let hasMultipleCameras = false;

    async function detectMultipleCameras() {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(d => d.kind === 'videoinput');
        hasMultipleCameras = videoDevices.length > 1;

        // Show switch camera button only on mobile with multiple cameras
        const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
        const switchBtn = document.getElementById('switchCameraBtn');

        if (switchBtn && hasMultipleCameras && isMobile) {
          switchBtn.style.display = 'flex';
        }

        log(`Detected ${videoDevices.length} cameras. Switch button: ${hasMultipleCameras && isMobile}`, 'info');
      } catch (error) {
        log(`Error detecting cameras: ${error.message}`, 'error');
      }
    }

    async function switchCamera() {
      if (!hasMultipleCameras) {
        showToast('No additional cameras available', 'error', 2000);
        return;
      }

      if (!localStream) {
        showToast('No video stream active', 'error', 2000);
        return;
      }

      try {
        log('Switching camera...', 'info');

        // Toggle facing mode
        currentFacingMode = currentFacingMode === 'user' ? 'environment' : 'user';

        // Stop current video tracks
        const videoTracks = localStream.getVideoTracks();
        videoTracks.forEach(track => track.stop());

        // Get new stream with switched camera
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: currentFacingMode,
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24 }
          },
          audio: false
        });

        // Replace video track
        const newVideoTrack = newStream.getVideoTracks()[0];
        const oldVideoTrack = localStream.getVideoTracks()[0];

        localStream.removeTrack(oldVideoTrack);
        localStream.addTrack(newVideoTrack);

        // Update local video element
        const localVideo = document.getElementById('localVideo');
        if (localVideo) {
          localVideo.srcObject = localStream;
        }

        // Update peer connection sender
        if (pc) {
          const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
          if (sender) {
            await sender.replaceTrack(newVideoTrack);
          }
        }

        const cameraName = currentFacingMode === 'user' ? 'front' : 'back';
        showToast(`Switched to ${cameraName} camera`, 'success', 2000);
        log(`Camera switched to: ${cameraName}`, 'info');

      } catch (error) {
        log(`Error switching camera: ${error.message}`, 'error');
        showToast('Failed to switch camera', 'error', 3000);
        currentFacingMode = currentFacingMode === 'user' ? 'environment' : 'user';
      }
    }

    // ========================================================================
    // 

// RECONNECTING TOAST - Auto Show/Hide
    // ========================================================================
    // ========================================================================
    // 

// CALL TIMER
    // ========================================================================
    let callTimerInterval = null;
    let callStartTimestamp = null;

    function startCallTimer() {
      if (callTimerStarted) {
        return;
      }
      callTimerStarted = true;
      callStartTimestamp = Date.now();
      const timerText = document.getElementById('timerText');
      const timerEl = document.getElementById('callTimer');
      if (timerEl) {
        timerEl.style.display = 'block';
      }

      if (callTimerInterval) {
        clearInterval(callTimerInterval);
      }

      callTimerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - callStartTimestamp) / 1000);
        const minutes = Math.floor(elapsed / 60).toString().padStart(2, '0');
        const seconds = (elapsed % 60).toString().padStart(2, '0');

        if (timerText) {
          timerText.textContent = `${minutes}:${seconds}`;
        }
      }, 1000);
    }

    function stopCallTimer() {
      if (callTimerInterval) {
        clearInterval(callTimerInterval);
        callTimerInterval = null;
      }
      callTimerStarted = false;
      const timerEl = document.getElementById('callTimer');
      if (timerEl) {
        timerEl.style.display = 'none';
      }
    }

    function initCallUiChrome() {
      remotePlaceholder = document.getElementById('remotePlaceholder');
      remotePlaceholderText = document.getElementById('remotePlaceholderText');
      showRemotePlaceholder('Connecting...');
      const remoteVideo = document.getElementById('remoteVideo');
      if (remoteVideo) {
        remoteVideo.classList.remove('remote-visible');
      }
      enterLocalPreviewMode();
      initDraggablePIP();
      detectMultipleCameras();
    }
