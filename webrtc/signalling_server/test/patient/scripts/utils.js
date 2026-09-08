function getUrlParams() {
      const params = new URLSearchParams(window.location.search);

      return {
        callId: params.get('callId'),
        doctorId: params.get('doctorId'),
        doctorName: params.get('doctorName'),
        patientId: params.get('patientId') || 'patient_web_test',
        authToken: params.get('authToken') || '',
        wsUrl: params.get('wsUrl') || null,
        serverUrl: params.get('serverUrl') || null,
        callDurationSeconds: params.get('callDurationSeconds') || params.get('countdownSeconds'),
        diagnostics: params.get('diagnostics') || params.get('debug') || params.get('debugStats')
      };
    }

    // ========================================================================
    // LOGGING
    // ========================================================================
    function log(message, type = 'info') {
      const logsEl = document.getElementById('logs');
      const entry = document.createElement('div');
      entry.className = `log-entry ${type}`;
      const timestamp = new Date().toLocaleTimeString();
      entry.textContent = `[${timestamp}] ${message}`;
      logsEl.appendChild(entry);
      logsEl.scrollTop = logsEl.scrollHeight;
      console.log(`[${type.toUpperCase()}] ${message}`);
    }

    function updateStatus(text, className) {
      // Update old status pill (hidden but kept for compatibility)
      const statusEl = document.getElementById('status');
      if (statusEl) {
        statusEl.textContent = text;
        statusEl.className = `status-pill ${className}`;
        statusEl.classList.add('fade-in');
      }

      // Update new overlay status
      const statusDot = document.getElementById('statusDotOverlay');
      const statusText = document.getElementById('statusTextOverlay');

      if (statusDot && statusText) {
        statusText.textContent = text;
        statusDot.className = 'status-dot-overlay';

        if (className === 'connected') {
          statusDot.classList.add('connected');
          statusText.textContent = 'Connected';
        } else if (className === 'connecting') {
          statusDot.classList.add('connecting');
          statusText.textContent = 'Connecting';
        } else if (className === 'error') {
          statusDot.classList.add('error');
        }
      }
    }

    function detectPerformanceProfile() {
      const ua = navigator.userAgent || '';
      const isAndroid = /Android/i.test(ua);
      const isWebView = /\bwv\)/i.test(ua) || /\bVersion\/\d+\.\d+ Chrome\/\d+\.\d+ Mobile Safari\//.test(ua);

      if (isAndroid && isWebView) {
        performanceProfile = 'lite';
        document.body.dataset.performance = 'lite';
        log('Applied Android WebView performance profile', 'info');
      }
    }

    function setupMediaElementDebugHooks() {
      const remoteVideo = document.getElementById('remoteVideo');
      if (remoteVideo && !remoteVideo._debugHooksApplied) {
        const logRemote = (eventName) => () => {
          const payload = {
            event: eventName,
            videoWidth: remoteVideo.videoWidth,
            videoHeight: remoteVideo.videoHeight,
            readyState: remoteVideo.readyState,
            paused: remoteVideo.paused,
            ended: remoteVideo.ended
          };
          if (eventName === 'error' && remoteVideo.error) {
            payload.errorCode = remoteVideo.error.code;
            payload.errorMessage = remoteVideo.error.message;
          }
          if (eventName === 'playing') {
            remotePlaybackUserActivated = true;
            remotePlaybackEverSucceeded = true;
            notifyNative('remote_video_playing');
            hideRemotePlaceholder();
          }
          if (eventName === 'pause' || eventName === 'ended') {
            remotePlaybackUserActivated = false;
            if (remotePlaybackEverSucceeded) {
              debugVideo('REMOTE_VIDEO_PAUSED_AFTER_SUCCESS', {
                event: eventName,
                reason: `${eventName}_event`,
                paused: remoteVideo.paused,
                readyState: remoteVideo.readyState
              });
              attemptRemoteVideoPlayback(`${eventName}_auto_resume`);
              showRemotePlaceholder('Resuming video…');
            }
          }

          if ((eventName === 'loadedmetadata' || eventName === 'canplay' || eventName === 'waiting' || eventName === 'stalled') && !remotePlaybackUserActivated) {
            attemptRemoteVideoPlayback(`media_event_${eventName}`);
          }

          debugVideo(`REMOTE_${eventName.toUpperCase()}`, payload);
        };

        ['loadedmetadata', 'canplay', 'playing', 'pause', 'waiting', 'stalled', 'suspend', 'ended', 'error'].forEach(evt => {
          remoteVideo.addEventListener(evt, logRemote(evt));
        });

        remoteVideo._debugHooksApplied = true;
        debugVideo('REMOTE_ELEMENT_HOOKED', {
          videoWidth: remoteVideo.videoWidth,
          videoHeight: remoteVideo.videoHeight
        });
      }

      const localVideo = document.getElementById('localVideo');
      if (localVideo && !localVideo._debugHooksApplied) {
        const logLocal = (eventName) => () => {
          debugVideo(`LOCAL_${eventName.toUpperCase()}`, {
            videoWidth: localVideo.videoWidth,
            videoHeight: localVideo.videoHeight,
            readyState: localVideo.readyState,
            paused: localVideo.paused,
            ended: localVideo.ended
          });
        };

        ['loadedmetadata', 'canplay', 'playing', 'pause', 'waiting', 'stalled', 'suspend', 'ended', 'error'].forEach(evt => {
          localVideo.addEventListener(evt, logLocal(evt));
        });

        localVideo._debugHooksApplied = true;
        debugVideo('LOCAL_ELEMENT_HOOKED', {
          videoWidth: localVideo.videoWidth,
          videoHeight: localVideo.videoHeight
        });
      }
    }

    function attemptRemoteVideoPlayback(trigger = 'unknown', options = {}) {
      const allowDefer = options.allowDefer !== false;
      const remoteVideo = document.getElementById('remoteVideo');
      if (!remoteVideo) {
        debugVideo('PLAY_ATTEMPT_SKIPPED', {
          video: 'remote',
          trigger,
          reason: 'missing_element'
        });
        return;
      }

      if (!remoteVideo.srcObject) {
        debugVideo('PLAY_ATTEMPT_SKIPPED', {
          video: 'remote',
          trigger,
          reason: 'missing_srcObject',
          videoReadyState: remoteVideo.readyState
        });
        return;
      }

      const documentHidden = typeof document !== 'undefined' ? document.hidden : false;
      if (documentHidden && allowDefer) {
        reportRemoteVideoAutoplay('deferred', {
          trigger,
          reason: 'document_hidden',
          videoReadyState: remoteVideo.readyState,
          hasSrcObject: !!remoteVideo.srcObject
        });
        deferredRemoteAutoplayTrigger = trigger;
        return;
      }

      debugVideo('PLAY_ATTEMPT', {
        video: 'remote',
        trigger,
        videoPaused: remoteVideo.paused,
        videoReadyState: remoteVideo.readyState,
        videoWidth: remoteVideo.videoWidth,
        videoHeight: remoteVideo.videoHeight,
        hasSrcObject: !!remoteVideo.srcObject,
        currentTime: remoteVideo.currentTime
      });
      reportRemoteVideoAutoplay('attempt', {
        trigger,
        videoPaused: remoteVideo.paused,
        videoReadyState: remoteVideo.readyState,
        videoWidth: remoteVideo.videoWidth,
        videoHeight: remoteVideo.videoHeight,
        hasSrcObject: !!remoteVideo.srcObject,
        muted: remoteVideo.muted,
        currentTime: remoteVideo.currentTime
      });

      remoteVideo.play()
        .then(() => {
          remotePlaybackUserActivated = true;
          remotePlaybackEverSucceeded = true;
          deferredRemoteAutoplayTrigger = null;
          hideRemotePlaceholder();
          reportRemoteVideoAutoplay('success', {
            trigger,
            videoPaused: remoteVideo.paused,
            videoReadyState: remoteVideo.readyState,
            muted: remoteVideo.muted,
            currentTime: remoteVideo.currentTime
          });
          syncRemoteAudioMuteState(`play_success_${trigger}`);
          debugVideo('PLAY_SUCCESS', {
            video: 'remote',
            trigger,
            videoPaused: remoteVideo.paused,
            videoReadyState: remoteVideo.readyState,
            videoWidth: remoteVideo.videoWidth,
            videoHeight: remoteVideo.videoHeight,
            currentTime: remoteVideo.currentTime
          });
        })
        .catch(err => {
          remotePlaybackUserActivated = false;
          showRemotePlaceholder(remotePlaybackEverSucceeded ? 'Reconnecting…' : 'Preparing video…');
          syncRemoteAudioMuteState(`play_failed_${trigger}`);
          log(`Remote video play warning (${trigger}): ${err.message}`, 'info');
          debugVideo('PLAY_FAILED', {
            video: 'remote',
            trigger,
            error: err.message,
            errorName: err.name,
            videoReadyState: remoteVideo.readyState,
            videoPaused: remoteVideo.paused,
            hasSrcObject: !!remoteVideo.srcObject,
            currentTime: remoteVideo.currentTime
          });
          reportRemoteVideoAutoplay('failure', {
            trigger,
            error: err.message,
            errorName: err.name,
            videoReadyState: remoteVideo.readyState,
            videoPaused: remoteVideo.paused,
            hasSrcObject: !!remoteVideo.srcObject,
            muted: remoteVideo.muted,
            currentTime: remoteVideo.currentTime
          });
          if (allowDefer && (err.name === 'AbortError' || err.name === 'NotAllowedError')) {
            reportRemoteVideoAutoplay('deferred', {
              trigger,
              reason: err.name,
              videoReadyState: remoteVideo.readyState
            });
            deferredRemoteAutoplayTrigger = trigger;
          }
        });
    }

  
