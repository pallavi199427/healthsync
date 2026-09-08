// APP LIFECYCLE MANAGEMENT
    // ========================================================================
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        log('App backgrounded', 'info');
        isAppActive = false;
        notifyNative('webview_backgrounded', { callId });
        const remoteVideo = document.getElementById('remoteVideo');
        debugVideo('BACKGROUNDED', {
          remoteHasSrcObject: remoteVideo ? !!remoteVideo.srcObject : null,
          remoteVideoPaused: remoteVideo ? remoteVideo.paused : null,
          remoteReadyState: remoteVideo ? remoteVideo.readyState : null,
          remoteVideoWidth: remoteVideo ? remoteVideo.videoWidth : null,
          remoteVideoHeight: remoteVideo ? remoteVideo.videoHeight : null
        });
      } else {
        log('App foregrounded', 'info');
        isAppActive = true;
        notifyNative('webview_foregrounded', { callId });
        resumeDeferredAutoplay('visibilitychange');

        const tracksActive = localStream && localStream.getTracks().some(track => track.readyState !== 'ended');
        if (!tracksActive) {
          recoverLocalMedia('foreground_resume');
        }

        if (localStream && pc) {
          const localVideo = document.getElementById('localVideo');
          const remoteVideo = document.getElementById('remoteVideo');

          // DEBUG: Send video states to native
          debugVideo('FOREGROUNDED', {
            localHasSrcObject: !!localVideo.srcObject,
            localPaused: localVideo.paused,
            localReadyState: localVideo.readyState,
            remoteHasSrcObject: !!remoteVideo.srcObject,
            remotePaused: remoteVideo.paused,
            remoteReadyState: remoteVideo.readyState,
            remoteVideoWidth: remoteVideo.videoWidth,
            remoteVideoHeight: remoteVideo.videoHeight
          });

          // CRITICAL FIX FOR ANDROID TELECOM: Always play local video on foreground
          // Even if srcObject exists, it might be paused from background state
          if (localVideo.srcObject) {
            log('Local video exists, ensuring playback on foreground', 'info');
            playLocalVideoElement('visibilitychange_existing_src');
          } else {
            // Restore srcObject if missing
            localVideo.srcObject = localStream;
            log('Restored local video srcObject after foreground', 'success');
            playLocalVideoElement('visibilitychange_restore_src');
          }

          // CRITICAL FIX FOR ANDROID TELECOM: Always play remote video on foreground
          // This fixes the frozen video issue when app starts in background
          if (remoteVideo.srcObject) {
            log('Remote video exists, ensuring playback on foreground', 'info');
            attemptRemoteVideoPlayback('visibilitychange_existing_src');
          } else {
            // Try to restore remote stream from receivers
            const receivers = pc.getReceivers();
            if (receivers.length > 0 && receivers[0].track) {
              const remoteStream = new MediaStream();
              receivers.forEach(receiver => {
                if (receiver.track) {
                  remoteStream.addTrack(receiver.track);
                }
              });
              if (remoteStream.getTracks().length > 0) {
                remoteVideo.srcObject = remoteStream;
                log('Restored remote video srcObject after foreground', 'success');
                attemptRemoteVideoPlayback('visibilitychange_reattach');
              }
            }
          }
        }

        if (ws && ws.readyState !== WebSocket.OPEN && initializationComplete) {
          log('Reconnecting WebSocket after foreground...', 'info');
          attemptWebSocketReconnect();
        }
      }
    });

    // ========================================================================
    // KEYBOARD SHORTCUTS (for developers)
    // ========================================================================
    if (diagnosticsEnabled) {
      document.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key === 'D') {
          event.preventDefault();
          const panel = document.getElementById('diagnosticsPanel');
          const fpsBadge = document.getElementById('fpsBadge');
          if (panel) {
            panel.classList.toggle('visible');
          }
          if (fpsBadge) {
            fpsBadge.classList.toggle('visible');
          }
          const isVisible = panel?.classList.contains('visible');
          showToast(
            isVisible ? 'Diagnostics panel shown' : 'Diagnostics panel hidden',
            'info',
            2000
          );
        }
      });
    }

    // ========================================================================
    // WINDOW LIFECYCLE
    // ========================================================================
    window.addEventListener('load', () => {
      log('Window loaded', 'info');
      initialize();
    });

    window.addEventListener('beforeunload', () => {
      log('Window unloading...', 'info');
      cleanup();
    });

    window.addEventListener('pagehide', () => {
      log('Page hidden (iOS may be terminating)', 'info');
      cleanup();
      notifyNative('webview_destroyed', { callId });
    });

    // ========================================================================
    // GLOBAL ERROR HANDLER
    // ========================================================================
    window.addEventListener('error', (event) => {
      log(`Global error: ${event.message}`, 'error');
      notifyNative('error', {
        type: 'javascript_error',
        message: event.message,
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno
      });
    });

  window.addEventListener('unhandledrejection', (event) => {
    log(`Unhandled promise rejection: ${event.reason}`, 'error');
    notifyNative('error', {
      type: 'unhandled_rejection',
      reason: event.reason
    });
  });

  // ========================================================================
  // 

// Add to window load event
    const originalWindowLoad = window.onload;
    window.onload = function() {
      if (originalWindowLoad) {
        originalWindowLoad();
      }
      initCallUiChrome();

      // AUDIO FIX: Verify initial mute state on page load
      console.log('Initial mic mute state:', isMicMuted);
      if (isMicMuted) {
        console.error('❌ Microphone is muted on page load! This is a bug.');
        isMicMuted = false;
      }
    };
  
