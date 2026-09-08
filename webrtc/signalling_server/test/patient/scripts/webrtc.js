function checkBrowserSupport() {
      const checks = [
        {
          test: () => navigator.mediaDevices && navigator.mediaDevices.getUserMedia,
          name: 'getUserMedia'
        },
        {
          test: () => window.RTCPeerConnection,
          name: 'RTCPeerConnection'
        },
        {
          test: () => window.WebSocket,
          name: 'WebSocket'
        }
      ];

      for (const check of checks) {
        if (!check.test()) {
          log(`${check.name} not supported`, 'error');
          updateStatus(`Error: ${check.name} not supported`, 'error');
          showErrorModal(
            'Browser Not Supported',
            `Your browser doesn't support ${check.name}. Please use a modern browser like Chrome, Firefox, or Safari.`,
            '🚫'
          );
          notifyNative('error', {
            type: 'browser_unsupported',
            feature: check.name
          });
          return false;
        }
      }

      log('Browser support check passed', 'success');
      return true;
    }

    // ========================================================================
    // MEDIA CONSTRAINTS (WhatsApp-Style: Start Low, Scale Up)
    // ========================================================================
    function getMediaConstraints() {
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const isAndroid = /Android/.test(navigator.userAgent);
      const isMobile = isIOS || isAndroid;

      // WhatsApp Strategy: Start at 240p on mobile, 360p on desktop
      // Only increase if network is proven excellent
      if (isMobile) {
        return {
          video: {
            facingMode: 'user',
            width: { ideal: 426, max: 640 },      // 240p (WhatsApp default)
            height: { ideal: 240, max: 360 },
            frameRate: { ideal: 15, max: 24 },    // 15fps for smoothness
            advanced: [{
              googNoiseReduction: true,           // WhatsApp-style denoising
              googCpuOveruseDetection: true,      // Auto-reduce on slow devices
              googHighpassFilter: true            // Remove low-frequency noise
            }]
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        };
      }

      // Desktop: Start at 360p (not 720p) for better initial connection
      return {
        video: {
          facingMode: 'user',
          width: { ideal: 640, max: 854 },        // 360p (WhatsApp desktop)
          height: { ideal: 360, max: 480 },
          frameRate: { ideal: 24, max: 30 },      // 24fps for smoothness
          advanced: [{
            googNoiseReduction: true,
            googCpuOveruseDetection: true,
            googHighpassFilter: true
          }]
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: 48000
        }
      };
    }

    // ========================================================================
    // INITIALIZATION - PROPER SEQUENCING
    // ========================================================================
    async function initialize() {
      try {
        log('WebView initializing...', 'info');
        updateStatus('Initializing...', 'connecting');
        const stopProgress = showConnectionProgress();

        detectPerformanceProfile();

        // Initialize diagnostics tabs
        initDiagnosticsTabs();

        // Step 1: Feature detection
        if (!checkBrowserSupport()) {
          stopProgress();
          return;
        }

        // Step 2: Parse and validate parameters
        const params = getUrlParams();
        if (!params.callId || !params.doctorId) {
          const error = 'Missing required parameters (callId, doctorId)';
          log(`${error}`, 'error');
          updateStatus('Error: Invalid parameters', 'error');
          showErrorModal(
            'Invalid Call Parameters',
            'The call link is missing required information. Please contact support.',
            '⚠️'
          );
          notifyNative('error', { type: 'invalid_params', message: error });
          stopProgress();
          return;
        }

        // Set global state
        callId = params.callId;
        doctorId = params.doctorId;
        doctorName = (params.doctorName || '').trim() || null;
        patientId = params.patientId;
        authToken = params.authToken;
        const diagnosticsFlag = (params.diagnostics || '').toLowerCase();
        let debugLogsEnabled = false;
        let showDiagnosticsPanel = false;
        if (diagnosticsFlag) {
          diagnosticsEnabled = diagnosticsFlag === 'true' ||
            diagnosticsFlag === '1' ||
            diagnosticsFlag === 'debug' ||
            diagnosticsFlag === 'stats';
          debugLogsEnabled = diagnosticsFlag === 'debug';
          showDiagnosticsPanel = diagnosticsFlag === 'debug' || diagnosticsFlag === 'stats';
        }
        const rootEl = document.getElementById('callRoot');
        if (rootEl) {
          rootEl.classList.toggle('debug', debugLogsEnabled);
        }

        // Store diagnostics visibility preference
        window.showDiagnosticsPanel = showDiagnosticsPanel;

        const durationParam = parseInt(params.callDurationSeconds || '', 10);
        if (!Number.isNaN(durationParam) && durationParam > 0) {
          countdownTotalSeconds = durationParam;
        }
        if (countdownTotalSeconds > 0) {
          countdownRemaining = countdownTotalSeconds;
          callDeadlineEpoch = Date.now() + countdownTotalSeconds * 1000;
          updateCountdownDisplay(countdownRemaining);
          startCountdownTimer();
        } else {
          countdownRemaining = null;
          callDeadlineEpoch = null;
          updateCountdownDisplay(null);
        }

        // Build WebSocket URL
        WS_URL = params.wsUrl || buildWebSocketUrl();

        // Update UI
        document.getElementById('callIdDisplay').textContent = callId;
        document.getElementById('doctorIdDisplay').textContent = doctorId;
        document.getElementById('doctorNameDisplay').textContent = doctorName || doctorId;
        document.getElementById('patientIdDisplay').textContent = patientId;

        // Update new overlay elements
        const doctorNameOverlay = document.getElementById('doctorNameOverlay');
        if (doctorNameOverlay) {
          doctorNameOverlay.textContent = doctorName || 'Doctor';
        }
        const remoteNameEl = document.getElementById('remoteNameText');
        if (remoteNameEl) {
          remoteNameEl.textContent = doctorName || 'Doctor';
        }

        // Initialize network indicator (old element may not exist)
        const networkQualityEl = document.getElementById('networkQuality');
        if (networkQualityEl) {
          updateNetworkIndicator(networkQualityEl, null, 0);
        }

        log(`Call: ${callId}`, 'success');
        log(`Doctor: ${doctorName || doctorId}, Patient: ${patientId}`, 'info');
        log(`WebSocket: ${WS_URL}`, 'info');

        setupMediaElementDebugHooks();

        // Step 3: Setup local media (critical - must happen before WebSocket)
        await setupLocalMedia();

        // Step 4: Setup peer connection (must have local stream first)
        setupPeerConnection();

        // Step 5: Connect to signaling server (last step)
        connectWebSocket();

        // Start battery monitoring
        startBatteryMonitor();

        // Detect connection type
        detectConnectionType();

        initializationComplete = true;
        stopProgress();

        // DEBUG: Log page initialization state
        debugVideo('PAGE_INITIALIZED', {
          visibilityState: document.visibilityState,
          performanceProfile
        });

        notifyNative('webview_ready', {
          callId,
          patientId,
          doctorId,
          doctorName: doctorName || null
        });

      } catch (error) {
        log(`Initialization error: ${error.message}`, 'error');
        updateStatus('Initialization failed', 'error');
        showErrorModal(
          'Initialization Failed',
          `Failed to start the call: ${error.message}. Please try again or contact support.`,
          '❌'
        );
        notifyNative('error', {
          type: 'initialization_failed',
          message: error.message,
          stack: error.stack
        });
      }
    }

    // ========================================================================
    // BUILD WEBSOCKET URL
    // ========================================================================
    function buildWebSocketUrl() {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const hostname = window.location.hostname;
      return `${protocol}//${hostname}:${DEFAULT_WS_PORT}`;
    }

    // ========================================================================
    // SETUP LOCAL MEDIA - CRITICAL SEQUENCING
    // ========================================================================
    /**
     * VIDEO ROUTING EXPLANATION:
     *
     * Local Video (Your Camera):
     * 1. getUserMedia() captures local camera/mic → localStream
     * 2. localStream assigned to #localVideo element (PiP in bottom-right)
     * 3. localStream tracks added to RTCPeerConnection (sent to doctor)
     * 4. .play() called explicitly (required for iOS/mobile autoplay)
     *
     * Remote Video (Doctor's Camera):
     * 1. RTCPeerConnection receives tracks via pc.ontrack event
     * 2. Remote tracks come in event.streams[0] → remoteStream
     * 3. remoteStream assigned to #remoteVideo element (main video)
     * 4. .play() called explicitly (required for iOS/mobile autoplay)
     *
     * Both videos MUST call .play() even with autoplay attribute on mobile!
     */
    async function playLocalVideoElement(trigger, options = {}) {
      const allowDefer = options.allowDefer !== false;
      const localVideo = document.getElementById('localVideo');
      if (!localVideo) {
        reportLocalVideoAutoplay('skipped', { trigger, reason: 'missing_local_element' });
        return false;
      }

      const documentHidden = typeof document !== 'undefined' ? document.hidden : false;
      if (documentHidden && allowDefer) {
        reportLocalVideoAutoplay('deferred', { trigger, reason: 'document_hidden' });
        deferredLocalAutoplayTrigger = trigger;
        return false;
      }

      const attemptPayload = {
        trigger,
        videoPaused: localVideo.paused,
        videoReadyState: localVideo.readyState
      };
      debugVideo('PLAY_ATTEMPT', { video: 'local', ...attemptPayload });
      reportLocalVideoAutoplay('attempt', attemptPayload);

      try {
        await localVideo.play();
        const successPayload = {
          trigger,
          videoPaused: localVideo.paused,
          videoReadyState: localVideo.readyState
        };
        log('Local video playback started', 'success');
        debugVideo('PLAY_SUCCESS', { video: 'local', ...successPayload });
        reportLocalVideoAutoplay('success', successPayload);
        deferredLocalAutoplayTrigger = null;
        return true;
      } catch (error) {
        const failurePayload = {
          trigger,
          error: error.message,
          errorName: error.name,
          videoReadyState: localVideo.readyState,
          videoPaused: localVideo.paused
        };
        debugVideo('PLAY_FAILED', { video: 'local', ...failurePayload });
        reportLocalVideoAutoplay('failure', failurePayload);

        if (allowDefer && (error.name === 'AbortError' || error.name === 'NotAllowedError')) {
          reportLocalVideoAutoplay('deferred', { trigger, reason: error.name });
          deferredLocalAutoplayTrigger = trigger;
        }
        return false;
      }
    }

    async function setupLocalMedia() {
      try {
        log('Requesting local media...', 'info');
        updateStatus('Accessing camera/microphone...', 'connecting');

        const constraints = getMediaConstraints();
        log(`Media constraints: ${JSON.stringify(constraints)}`, 'info');

        localStream = await navigator.mediaDevices.getUserMedia(constraints);

        // Attach to video element immediately
        const localVideo = document.getElementById('localVideo');
        localVideo.srcObject = localStream;

        // CRITICAL: Explicitly play the video (required for iOS/mobile)
        await playLocalVideoElement('setupLocalMedia');

        // Log track details, enable, and monitor lifecycle
        attachLocalTrackHandlers(localStream);

        log('Local media stream obtained', 'success');
        showToast('Camera and microphone ready', 'success', 2000);

        // AUDIO FIX: Immediately check audio track state after getUserMedia
        const audioTracks = localStream.getAudioTracks();
        if (audioTracks.length > 0) {
          const audioTrack = audioTracks[0];
          log(`Audio track settings: ${JSON.stringify(audioTrack.getSettings())}`, 'info');

          // Verify track is enabled right after obtaining media
          if (!audioTrack.enabled) {
            console.error('❌ BUG FOUND: Audio track disabled immediately after getUserMedia!');
            audioTrack.enabled = true;
          } else {
            console.log('✅ Audio track correctly enabled:', audioTrack.label);
          }
        }

        notifyNative('media_ready', {
          videoTrack: localStream.getVideoTracks()[0]?.label,
          audioTrack: localStream.getAudioTracks()[0]?.label,
          videoEnabled: localStream.getVideoTracks()[0]?.enabled,
          audioEnabled: localStream.getAudioTracks()[0]?.enabled
        });
        debugVideo('LOCAL_MEDIA_READY', {
          videoTrack: localStream.getVideoTracks()[0]?.label || null,
          audioTrack: localStream.getAudioTracks()[0]?.label || null,
          videoEnabled: localStream.getVideoTracks()[0]?.enabled ?? null,
          audioEnabled: localStream.getAudioTracks()[0]?.enabled ?? null
        });

        if (diagnosticsEnabled) {
          startDiagnostics();
        }

      } catch (error) {
        log(`Media access failed: ${error.name} - ${error.message}`, 'error');
        updateStatus('Error: Camera/mic access denied', 'error');
        debugVideo('LOCAL_MEDIA_ERROR', {
          error: error.message,
          errorName: error.name
        });

        let errorMessage = 'Unable to access your camera and microphone. ';
        if (error.name === 'NotAllowedError') {
          errorMessage += 'Please allow camera and microphone permissions in your browser settings.';
        } else if (error.name === 'NotFoundError') {
          errorMessage += 'No camera or microphone found on your device.';
        } else {
          errorMessage += error.message;
        }

        showErrorModal('Media Access Error', errorMessage, '📹');

        notifyNative('error', {
          type: 'media_access_denied',
          name: error.name,
          message: error.message
        });

        throw error;
      }
    }

    // ========================================================================
    // SETUP PEER CONNECTION
    // ========================================================================
    function attachLocalTrackHandlers(stream) {
      if (!stream) {
        return;
      }

      stream.getTracks().forEach(track => {
        log(`${track.kind} track: ${track.label}`, 'success');
        log(` - Enabled: ${track.enabled}, Muted: ${track.muted}, ReadyState: ${track.readyState}`, 'info');

        // CRITICAL FIX: Force enable track (was sometimes disabled)
        if (!track.enabled) {
          console.warn(`⚠️ ${track.kind} track was disabled! Force-enabling...`);
        }
        track.enabled = true;

        // Verify it's actually enabled (especially for audio)
        if (track.kind === 'audio' && !track.enabled) {
          console.error(`❌ FAILED to enable audio track! Check browser permissions.`);
        }

        track.onended = () => {
          log(`Local ${track.kind} track ended`, 'error');
          notifyNative('local_track_ended', { kind: track.kind });
          if (!callFinalized) {
            recoverLocalMedia(`track_${track.kind}_ended`);
          }
        };

        track.onmute = () => {
          log(`Local ${track.kind} muted`, 'info');
        };

        track.onunmute = () => {
          log(`Local ${track.kind} unmuted`, 'info');
        };
      });
    }

    async function recoverLocalMedia(reason) {
      if (recoveringLocalMedia || callFinalized || !shouldAttemptRecovery()) {
        return;
      }

      recoveringLocalMedia = true;
      log(`Attempting to recover local media (${reason})`, 'warning');
      showToast('Recovering camera/microphone...', 'warning');
      debugVideo('LOCAL_MEDIA_RECOVERY_ATTEMPT', { reason });

      try {
        const constraints = getMediaConstraints();
        const replacementStream = await navigator.mediaDevices.getUserMedia(constraints);

        attachLocalTrackHandlers(replacementStream);

        const newVideoTrack = replacementStream.getVideoTracks()[0] || null;
        const newAudioTrack = replacementStream.getAudioTracks()[0] || null;

        const localVideoEl = document.getElementById('localVideo');
        if (localVideoEl) {
          localVideoEl.srcObject = replacementStream;
          // CRITICAL: Restart video playback after recovery (required for iOS/mobile)
          try {
            debugVideo('PLAY_ATTEMPT', {
              video: 'local',
              trigger: 'recoverLocalMedia',
              videoPaused: localVideoEl.paused,
              videoReadyState: localVideoEl.readyState
            });
            await localVideoEl.play();
            log('Local video playback restarted after recovery', 'success');
            debugVideo('PLAY_SUCCESS', {
              video: 'local',
              trigger: 'recoverLocalMedia',
              videoPaused: localVideoEl.paused,
              videoReadyState: localVideoEl.readyState
            });
          } catch (playError) {
            log(`Local video play warning after recovery: ${playError.message}`, 'info');
            debugVideo('PLAY_FAILED', {
              video: 'local',
              trigger: 'recoverLocalMedia',
              error: playError.message,
              errorName: playError.name,
              videoReadyState: localVideoEl.readyState,
              videoPaused: localVideoEl.paused
            });
          }
        }

        if (pc) {
          const senders = pc.getSenders();
          if (newVideoTrack) {
            const videoSender = senders.find(sender => sender.track && sender.track.kind === 'video');
            if (videoSender) {
              await videoSender.replaceTrack(newVideoTrack);
            } else {
              pc.addTrack(newVideoTrack, replacementStream);
            }
          }

          if (newAudioTrack) {
            const audioSender = senders.find(sender => sender.track && sender.track.kind === 'audio');
            if (audioSender) {
              await audioSender.replaceTrack(newAudioTrack);
            } else {
              pc.addTrack(newAudioTrack, replacementStream);
            }
          }
        }

        if (localStream) {
          localStream.getTracks().forEach(track => {
            try {
              track.stop();
            } catch (_) { }
          });
        }

        localStream = replacementStream;

        notifyNative('media_recovered', {
          reason,
          videoTrack: newVideoTrack ? newVideoTrack.label : null,
          audioTrack: newAudioTrack ? newAudioTrack.label : null
        });
        debugVideo('LOCAL_MEDIA_RECOVERED', {
          reason,
          videoTrack: newVideoTrack ? newVideoTrack.label : null,
          audioTrack: newAudioTrack ? newAudioTrack.label : null
        });
        log('Local media recovered successfully', 'success');
        showToast('Media recovered successfully', 'success', 2000);
      } catch (error) {
        log(`Media recovery failed: ${error.name} - ${error.message}`, 'error');
        showErrorModal(
          'Media Recovery Failed',
          'Unable to restart camera/microphone. Please check your device settings.',
          '❌'
        );
        notifyNative('error', {
          type: 'media_recovery_failed',
          name: error.name,
          message: error.message || 'Unable to restart camera/microphone'
        });
        debugVideo('LOCAL_MEDIA_RECOVERY_FAILED', {
          reason,
          error: error.message,
          errorName: error.name
        });
      } finally {
        recoveringLocalMedia = false;
      }
    }

    // ========================================================================
    // SETUP PEER CONNECTION
    // ========================================================================
    function setupPeerConnection() {
      try {
        log('Creating RTCPeerConnection...', 'info');

        pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        pc.addEventListener('connectionstatechange', handleConnectionStateChange);
        log('RTCPeerConnection created', 'success');
        debugVideo('PEER_CONNECTION_CREATED', {
          iceServersCount: Array.isArray(ICE_SERVERS) ? ICE_SERVERS.length : null
        });

        if (!localStream) {
          throw new Error('Local stream not available');
        }

        // Add tracks with WhatsApp-style single adaptive stream + temporal SVC
        localStream.getTracks().forEach(track => {
          const sender = pc.addTrack(track, localStream);
          log(`Added ${track.kind} track to peer connection`, 'info');
          debugVideo('LOCAL_TRACK_ADDED', {
            trackKind: track.kind,
            trackLabel: track.label || null
          });

          // AUDIO FIX: Verify audio track is enabled when adding to peer connection
          if (track.kind === 'audio') {
            console.log(`🎤 Audio track added to peer connection:`, {
              enabled: track.enabled,
              muted: track.muted,
              readyState: track.readyState,
              label: track.label
            });

            if (!track.enabled) {
              console.error('❌ AUDIO TRACK DISABLED when adding to peer connection!');
              track.enabled = true;
            }
          }

          // ✨ WHATSAPP STRATEGY: Single stream + Temporal SVC (not simulcast)
          // Temporal SVC allows browser to drop frames intelligently
          if (track.kind === 'video') {
            try {
              const parameters = sender.getParameters();
              if (!parameters.encodings || parameters.encodings.length === 0) {
                // WhatsApp-style: Single adaptive stream with temporal layers
                parameters.encodings = [{
                  maxBitrate: currentBitrateLimit, // Start at 300 kbps
                  minBitrate: Math.floor(currentBitrateLimit * 0.8), // CBR mode
                  scaleResolutionDownBy: 1.0,
                  scalabilityMode: 'L1T3' // 1 spatial layer, 3 temporal layers (7.5/15/30 fps)
                }];

                sender.setParameters(parameters).then(() => {
                  log('✅ WhatsApp-style: Single stream + Temporal SVC (L1T3)', 'success');
                }).catch(error => {
                  log(`SVC not supported, using basic adaptive stream: ${error.message}`, 'warning');
                  // Fallback: basic single stream
                  const fallbackParams = sender.getParameters();
                  fallbackParams.encodings = [{
                    maxBitrate: currentBitrateLimit,
                    minBitrate: Math.floor(currentBitrateLimit * 0.8)
                  }];
                  sender.setParameters(fallbackParams);
                });

                // Set content hint for better face encoding
                track.contentHint = 'motion'; // Optimize for human faces/movement
                log('✅ Content hint: motion (optimized for faces)', 'success');
              }
            } catch (error) {
              log(`Video track setup error: ${error.message}`, 'warning');
            }
          }
        });

        // ✨ AUDIO PRIORITIZATION: Ensure audio gets priority over video
        prioritizeAudio().catch(err => {
          log(`Audio prioritization failed: ${err.message}`, 'warning');
        });

        pc.ontrack = (event) => {
          log(`Received remote ${event.track.kind} track`, 'receive');
          const remoteVideo = document.getElementById('remoteVideo');

          // DEBUG: Log when remote track arrives
          debugVideo('TRACK_RECEIVED', {
            trackKind: event.track.kind,
            trackLabel: event.track.label || null,
            remoteVideoPaused: remoteVideo.paused,
            remoteVideoReadyState: remoteVideo.readyState,
            streamsLength: event.streams ? event.streams.length : 0,
            remoteVideoWidth: remoteVideo.videoWidth,
            remoteVideoHeight: remoteVideo.videoHeight
          });
          notifyNative('remote_track_received', {
            kind: event.track.kind,
            label: event.track.label || null,
            streamsLength: event.streams ? event.streams.length : 0,
            remoteStreamTrackKinds: remoteMediaStream ? remoteMediaStream.getTracks().map(t => `${t.kind}:${t.readyState}`) : []
          });

          if (!event.streams || event.streams.length === 0) {
            debugVideo('TRACK_STREAMS_EMPTY', {
              trackKind: event.track.kind,
              trackLabel: event.track.label || null,
              existingStreamTracks: remoteMediaStream ? remoteMediaStream.getTracks().map(t => t.kind) : [],
              hasSrcObject: !!remoteVideo.srcObject
            });
          }

          if (!remoteMediaStream) {
            remoteMediaStream = new MediaStream();
          }

          if (!remoteMediaStream.getTracks().includes(event.track)) {
            remoteMediaStream.addTrack(event.track);
          }

          if (remoteVideo.srcObject !== remoteMediaStream) {
            remoteVideo.srcObject = remoteMediaStream;
            log('Attached remote stream to video element', 'success');

            // DEBUG: Log after attaching srcObject
            debugVideo('SRCOBJECT_ATTACHED', {
              trackKind: event.track.kind,
              remoteVideoPaused: remoteVideo.paused,
              remoteVideoReadyState: remoteVideo.readyState,
              remoteVideoWidth: remoteVideo.videoWidth,
              remoteVideoHeight: remoteVideo.videoHeight,
              streamTrackKinds: remoteMediaStream ? remoteMediaStream.getTracks().map(t => t.kind) : []
            });
            notifyNative('remote_src_object_attached', {
              trackKind: event.track.kind,
              readyState: remoteVideo.readyState,
              videoWidth: remoteVideo.videoWidth,
              videoHeight: remoteVideo.videoHeight
            });
            tryNotifyRemoteVideoReady('srcObject_attached');
          }

          if (event.track.kind === 'video') {
            remoteVideoStarted = true;
            remotePlaybackUserActivated = false;
            hideRemotePlaceholder();
            if (!callTimerStarted) {
              startCallTimer();
            }
            notifyRemotePlaybackAttempt('ontrack');
            attemptRemoteVideoPlayback('ontrack');
            tryNotifyRemoteVideoReady('ontrack_video');
            showToast('Doctor joined the call', 'success', 3000);
            startCountdownTimer();
            startNetworkMonitor();

            // ✨ FREEZE FRAME: Set up video track monitoring
            remoteVideoTrack = event.track;
            setupVideoTrackMonitoring();
            log('🎥 Remote video track captured for freeze frame', 'info');
          } else if (event.track.kind === 'audio') {
            const remoteVideo = document.getElementById('remoteVideo');
            syncRemoteAudioMuteState('remote_audio_ready');
            notifyNative('remote_audio_ready', {
              muted: remoteVideo ? remoteVideo.muted : null,
              documentHidden: typeof document !== 'undefined' ? document.hidden : null,
              visibilityState: typeof document !== 'undefined' ? document.visibilityState : null,
              readyState: remoteVideo ? remoteVideo.readyState : null
            });
          }

          event.track.onended = () => {
            log(`Remote ${event.track.kind} track ended`, 'error');
            debugVideo('TRACK_ENDED', { trackKind: event.track.kind });
          };

          event.track.onmute = () => {
            log(`Remote ${event.track.kind} muted`, 'info');
            debugVideo('TRACK_MUTED', { trackKind: event.track.kind });
            if (event.track.kind === 'audio') {
              const indicator = document.getElementById('remoteMuteIndicator');
              if (indicator) {
                indicator.style.display = 'inline';
              }
            } else if (event.track.kind === 'video') {
              showRemotePlaceholder('Waiting for video…');
            }
          };

          event.track.onunmute = () => {
            log(`Remote ${event.track.kind} unmuted`, 'info');
            debugVideo('TRACK_UNMUTED', { trackKind: event.track.kind });
            if (event.track.kind === 'audio') {
              const indicator = document.getElementById('remoteMuteIndicator');
              if (indicator) {
                indicator.style.display = 'none';
              }
            } else if (event.track.kind === 'video') {
              hideRemotePlaceholder();
              notifyRemotePlaybackAttempt('track_unmute');
              attemptRemoteVideoPlayback('track_unmute');
              tryNotifyRemoteVideoReady('track_unmute');
            }
          };
        };

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            // RELIABILITY FIX: Validate candidate before sending
            // Invalid candidates (null/empty) cause connection failures
            const candidateObj = event.candidate.toJSON();
            if (!candidateObj.candidate ||
                candidateObj.candidate.trim() === '' ||
                candidateObj.sdpMid === null ||
                candidateObj.sdpMid === undefined) {
              log('⚠️ SKIPPING INVALID ICE CANDIDATE (missing required fields)', 'warning');
              console.warn('Invalid candidate details:', candidateObj);
              return; // Don't send invalid candidates
            }

            // CRITICAL FIX: Serialize ICE candidate properly using toJSON()
            // Previously: Raw RTCIceCandidate object → JSON.stringify() loses type/protocol/address fields
            // Now: event.candidate.toJSON() → All fields preserved (type, protocol, address, port, etc.)
            const msg = {
              type: 'ice-candidate',
              candidate: candidateObj,
              callId: callId
            };

            if (ws && ws.readyState === WebSocket.OPEN) {
              sendWebSocketMessage(msg);
              log('SEND: ICE candidate', 'send');
            } else if (ws && ws.readyState === WebSocket.CONNECTING) {
              // Buffer ICE candidates when WebSocket is connecting
              iceCandidateQueue.push(msg);
              log(`⏳ Buffered ICE candidate (WebSocket CONNECTING, queue size: ${iceCandidateQueue.length})`, 'info');
            } else {
              // WebSocket is closed or not initialized - buffer candidate
              iceCandidateQueue.push(msg);
              log(`⚠️ Buffered ICE candidate (WebSocket not ready, queue size: ${iceCandidateQueue.length})`, 'warning');
            }
          } else {
            log('✅ ICE gathering complete - all candidates generated', 'info');
          }
        };

        // RELIABILITY FIX: Connection watchdog variables
        let connectionWatchdog = null;
        const CONNECTION_TIMEOUT = 15000; // 15 seconds
        let connectionStartTime = 0;

        pc.oniceconnectionstatechange = async () => {
          const state = pc.iceConnectionState;
          log(`ICE connection state: ${state}`, 'info');

          // RELIABILITY FIX: Start watchdog when checking begins
          if (state === 'checking') {
            if (!connectionWatchdog) {
              connectionStartTime = Date.now();
              log(`⏱️ Starting connection watchdog (${CONNECTION_TIMEOUT}ms timeout)`, 'info');

              connectionWatchdog = setTimeout(() => {
                const elapsed = Date.now() - connectionStartTime;
                if (pc && pc.iceConnectionState === 'checking') {
                  log(`🚨 CONNECTION HUNG: Still in "checking" state after ${elapsed}ms`, 'error');
                  log('🔄 Forcing connection recovery...', 'warning');
                  showToast('Connection taking too long - attempting recovery', 'warning');

                  // Force recovery by recreating peer connection
                  recreatePeerConnection();
                }
              }, CONNECTION_TIMEOUT);
            }
          }

          // RELIABILITY FIX: Clear watchdog on success
          if (state === 'connected' || state === 'completed') {
            if (connectionWatchdog) {
              clearTimeout(connectionWatchdog);
              connectionWatchdog = null;
              const elapsed = Date.now() - connectionStartTime;
              log(`⏱️ Connection established in ${elapsed}ms (within ${CONNECTION_TIMEOUT}ms timeout) ✅`, 'success');
            }
          }

          // RELIABILITY FIX: Clear watchdog on failure (will be handled below)
          if (state === 'failed') {
            if (connectionWatchdog) {
              clearTimeout(connectionWatchdog);
              connectionWatchdog = null;
            }
          }

          if (state === 'failed' && shouldAttemptRecovery()) {
            try {
              log('ICE connection failed, attempting restart...', 'error');
              showToast('Connection issue - attempting recovery', 'warning');

              // Show freeze frame on ICE failure
              showFreezeFrame();

              // ✨ ENHANCED ICE RESTART: Restart ICE and renegotiate
              pc.restartIce();

              // If patient, recreate and send new offer with ICE restart
              const offer = await pc.createOffer({ iceRestart: true });
              await pc.setLocalDescription(offer);
              sendWebSocketMessage({ type: 'offer', offer });
              log('Sent new offer with ICE restart', 'info');

              // Set timeout: if still failed after 15 seconds, recreate peer connection
              if (iceFailedTimeout) {
                clearTimeout(iceFailedTimeout);
              }
              iceFailedTimeout = setTimeout(() => {
                if (pc && pc.iceConnectionState === 'failed' && shouldAttemptRecovery()) {
                  log('ICE restart timeout - attempting full peer connection recreation', 'error');
                  recreatePeerConnection();
                }
              }, 15000);

            } catch (error) {
              log(`ICE restart failed: ${error.message}`, 'error');
              attemptWebSocketReconnect();
            }
          } else if (state === 'connected' || state === 'completed') {
            // Clear all recovery timeouts if connection recovers
            if (iceFailedTimeout) {
              clearTimeout(iceFailedTimeout);
              iceFailedTimeout = null;
            }
            if (iceDisconnectedTimeout) {
              clearTimeout(iceDisconnectedTimeout);
              iceDisconnectedTimeout = null;
            }
            if (connectionDisconnectedTimeout) {
              clearTimeout(connectionDisconnectedTimeout);
              connectionDisconnectedTimeout = null;
            }
            if (connectionDisconnectedErrorTimeout) {
              clearTimeout(connectionDisconnectedErrorTimeout);
              connectionDisconnectedErrorTimeout = null;
            }
            if (connectionFailedTimeout) {
              clearTimeout(connectionFailedTimeout);
              connectionFailedTimeout = null;
            }
            if (connectionFailedErrorTimeout) {
              clearTimeout(connectionFailedErrorTimeout);
              connectionFailedErrorTimeout = null;
            }

            peerConnectionRecreationCount = 0; // Reset counter on successful connection
            reconnectAttempts = 0; // Reset WebSocket reconnect counter

            // Don't auto-hide freeze frame - let network quality check decide
            log('🧊 ICE connection established', 'success');
          } else if (state === 'disconnected') {
            // Show freeze frame on ICE disconnection
            log('🧊 ICE connection lost - showing freeze frame', 'warning');
            showFreezeFrame();

            // Clear any existing disconnected timeout to prevent accumulation
            if (iceDisconnectedTimeout) {
              clearTimeout(iceDisconnectedTimeout);
              iceDisconnectedTimeout = null;
            }

            // Give it 10 seconds before attempting restart
            iceDisconnectedTimeout = setTimeout(() => {
              if (pc && pc.iceConnectionState === 'disconnected' && shouldAttemptRecovery()) {
                log('ICE disconnected for 10s - attempting restart', 'warning');
                pc.restartIce();
              }
              iceDisconnectedTimeout = null;
            }, 10000);
          }
        };

        pc.onconnectionstatechange = () => {
          const state = pc.connectionState;
          document.getElementById('connState').textContent = state;
          log(`Connection state: ${state}`, 'info');

          switch (state) {
            case 'connected':
              updateStatus('Connected', 'connected');
              hasEverConnected = true; // Mark that we've connected at least once
              showToast('Call connected successfully', 'success', 3000);
              startDurationTimer();
              startCountdownTimer();
              startNetworkMonitor();
              startFrameCapture(); // ✨ Start capturing frames for freeze overlay
              hideFreezeFrame(); // Hide if shown during initial connection
              notifyNative('call_connected', { callId });
              break;

            case 'connecting':
              // ✨ DIFFERENTIATE: Initial connection vs reconnection
              if (!hasEverConnected) {
                // First time connecting - show "Connecting..." (expected by user)
                updateStatus('Connecting...', 'connecting');
                log('Initial connection in progress', 'info');
              } else {
                // Reconnection - keep status as "Connected" (seamless)
                log('Reconnecting (silent) - keeping status', 'info');
              }
              break;

            case 'disconnected':
              // ✨ SEAMLESS RECONNECTION: Don't change status, just show freeze frame
              // Keep status as "Connected" so user doesn't panic
              showFreezeFrame();
              {
                const recovering = shouldAttemptRecovery();
                notifyNative('call_disconnected', { callId, recovering });
                if (recovering) {
                  log('Connection disconnected - creating new offer with ICE restart', 'info');
                  // ✨ NO toast, NO status change - silent reconnection

                  // Clear any existing timeouts to prevent accumulation
                  if (connectionDisconnectedTimeout) {
                    clearTimeout(connectionDisconnectedTimeout);
                    connectionDisconnectedTimeout = null;
                  }
                  if (connectionDisconnectedErrorTimeout) {
                    clearTimeout(connectionDisconnectedErrorTimeout);
                    connectionDisconnectedErrorTimeout = null;
                  }

                  // ✨ FIX: Create and send new offer to re-establish connection
                  connectionDisconnectedTimeout = setTimeout(async () => {
                    if (pc && pc.connectionState === 'disconnected') {
                      try {
                        // Restart ICE and create new offer
                        pc.restartIce();
                        const offer = await pc.createOffer({ iceRestart: true });
                        await pc.setLocalDescription(offer);

                        // Send offer (will queue if WebSocket not ready)
                        sendWebSocketMessage({ type: 'offer', offer });
                        log('✅ Sent new offer with ICE restart', 'success');
                      } catch (error) {
                        log(`❌ Failed to create reconnection offer: ${error.message}`, 'error');
                        // Fall back to WebSocket reconnect
                        attemptWebSocketReconnect();
                      }
                    }
                    connectionDisconnectedTimeout = null;
                  }, 1000); // Wait 1s for network to stabilize

                  // Set timeout: Only show error if still disconnected after 30 seconds
                  connectionDisconnectedErrorTimeout = setTimeout(() => {
                    if (pc && pc.connectionState === 'disconnected' && !callFinalized) {
                      log('Still disconnected after 30s - showing error', 'error');
                      updateStatus('Disconnected', 'error');
                      showErrorModal(
                        'Connection Lost',
                        'Please check your internet connection.',
                        '📡'
                      );
                    }
                    connectionDisconnectedErrorTimeout = null;
                  }, 30000);
                } else if (!callFinalized) {
                  log('Disconnection outside allowed window; ending call', 'error');
                  showErrorModal(
                    'Connection Lost',
                    'The call has been disconnected. Please check your internet connection.',
                    '📡'
                  );
                  endCall('network_disconnected');
                }
              }
              break;

            case 'failed':
              log('Connection failed - creating new offer with ICE restart', 'error');
              // ✨ SEAMLESS RECONNECTION: Show freeze frame, NO status change
              showFreezeFrame();
              {
                const recovering = shouldAttemptRecovery();
                notifyNative('call_failed', {
                  callId,
                  reason: 'connection_failed',
                  recovering
                });
                if (recovering) {
                  // ✨ NO toast - silent retry

                  // Clear any existing timeouts to prevent accumulation
                  if (connectionFailedTimeout) {
                    clearTimeout(connectionFailedTimeout);
                    connectionFailedTimeout = null;
                  }
                  if (connectionFailedErrorTimeout) {
                    clearTimeout(connectionFailedErrorTimeout);
                    connectionFailedErrorTimeout = null;
                  }

                  // ✨ FIX: Create and send new offer immediately on failure
                  connectionFailedTimeout = setTimeout(async () => {
                    if (pc && pc.connectionState === 'failed') {
                      try {
                        // Restart ICE and create new offer
                        pc.restartIce();
                        const offer = await pc.createOffer({ iceRestart: true });
                        await pc.setLocalDescription(offer);

                        // Send offer
                        sendWebSocketMessage({ type: 'offer', offer });
                        log('✅ Sent recovery offer with ICE restart', 'success');
                      } catch (error) {
                        log(`❌ Failed to create recovery offer: ${error.message}`, 'error');
                        // Fall back to WebSocket reconnect
                        attemptWebSocketReconnect();
                      }
                    }
                    connectionFailedTimeout = null;
                  }, 500); // Faster on failure - 500ms

                  // Only show error if still failed after 30 seconds
                  connectionFailedErrorTimeout = setTimeout(() => {
                    if (pc && pc.connectionState === 'failed' && !callFinalized) {
                      log('Still failed after 30s - showing error', 'error');
                      updateStatus('Connection failed', 'error');
                      showErrorModal(
                        'Connection Failed',
                        'Unable to establish a stable connection. Please try again.',
                        '❌'
                      );
                    }
                    connectionFailedErrorTimeout = null;
                  }, 30000);
                } else if (!callFinalized) {
                  showErrorModal(
                    'Connection Failed',
                    'Unable to establish a stable connection. Please try again.',
                    '❌'
                  );
                  endCall('connection_failed');
                }
              }
              break;

            case 'closed':
              updateStatus('Connection closed', 'error');
              if (!callFinalized) {
                endCall('connection_closed');
              }
              break;
          }
        };

        log('Peer connection handlers configured', 'success');

      } catch (error) {
        log(`Peer connection setup failed: ${error.message}`, 'error');
        notifyNative('error', {
          type: 'peer_connection_failed',
          message: error.message
        });
        throw error;
      }
    }

    // ========================================================================
    // WEBSOCKET CONNECTION
    // ========================================================================
    function connectWebSocket() {
      if (!shouldAttemptRecovery()) {
        log('Skipping signaling connection - outside call window', 'info');
        return;
      }
      if (callFinalized) {
        log('Skipping signaling connection - call finalised', 'info');
        return;
      }
      try {
        log(`Connecting to signaling: ${WS_URL}`, 'info');
        updateStatus('Connecting to server...', 'connecting');

        ws = new WebSocket(WS_URL);

        ws.onopen = () => {
          log('WebSocket connected', 'success');
          wsReconnectAttempts = 0;
          offerSent = false;
          waitingForDoctor = false;

           if (callFinalized) {
             log('Call already finalised; closing signaling channel', 'info');
             try {
               ws.close(1000, 'call_finalized');
             } catch (_) {}
             return;
           }

          const registerMsg = {
            type: 'register',
            userId: patientId,
            callId: callId,
            role: 'patient',
            authToken: authToken
          };

          sendWebSocketMessage(registerMsg);
          log('SEND: register', 'send');
          notifyNative('signaling_connected', { callId });

          // ✨ Flush queued messages (e.g., offers sent during reconnection)
          if (wsMessageQueue.length > 0) {
            log(`Flushing ${wsMessageQueue.length} queued messages`, 'info');
            const queuedMessages = [...wsMessageQueue];
            wsMessageQueue = [];
            queuedMessages.forEach(msg => {
              ws.send(JSON.stringify(msg));
              log(`SEND queued: ${msg.type}`, 'send');
            });
          }

          // ✨ Flush queued ICE candidates
          if (iceCandidateQueue.length > 0) {
            log(`📤 Flushing ${iceCandidateQueue.length} buffered ICE candidates`, 'success');
            const queuedCandidates = [...iceCandidateQueue];
            iceCandidateQueue = [];
            queuedCandidates.forEach(msg => {
              ws.send(JSON.stringify(msg));
              log(`SEND buffered: ICE candidate`, 'send');
            });
          }
        };

        ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);
            log(`RECV: ${message.type}`, 'receive');
            handleSignalingMessage(message);
          } catch (error) {
            log(`Error parsing message: ${error.message}`, 'error');
          }
        };

        ws.onerror = (error) => {
          log('WebSocket error', 'error');
          updateStatus('WebSocket error', 'error');
          notifyNative('signaling_error', { callId });
        };

        ws.onclose = (event) => {
          log(`WebSocket closed (code: ${event.code}, reason: ${event.reason})`, 'info');

          const shouldReconnect =
            event.code !== 1000 &&
            isAppActive &&
            shouldAttemptRecovery() &&
            wsReconnectAttempts < WS_MAX_RECONNECT_ATTEMPTS;

          if (shouldReconnect) {
            attemptWebSocketReconnect();
          } else {
            // Connection closed permanently - clear queued messages
            if (event.code !== 1000 && !callFinalized) {
              notifyNative('signaling_disconnected', {
                code: event.code,
                reason: event.reason
              });
            }

            // Clear queues since we're not reconnecting
            if (wsMessageQueue.length > 0 || iceCandidateQueue.length > 0) {
              log(`🗑️ Clearing queues (connection closed permanently): ${wsMessageQueue.length} messages, ${iceCandidateQueue.length} ICE candidates`, 'warning');
              wsMessageQueue = [];
              iceCandidateQueue = [];
            }
          }
        };

      } catch (error) {
        log(`WebSocket connection failed: ${error.message}`, 'error');
        showErrorModal(
          'Server Connection Failed',
          'Unable to connect to the server. Please check your internet connection.',
          '🔌'
        );
        notifyNative('error', {
          type: 'websocket_failed',
          message: error.message
        });
      }
    }

    // ========================================================================
    // WEBSOCKET RECONNECTION (Exponential backoff)
    // ========================================================================
    function attemptWebSocketReconnect() {
      if (callFinalized || !shouldAttemptRecovery()) {
        log('Skipping reconnection - call finalised or outside window', 'info');
        return;
      }
      if (wsReconnectTimer) {
        log('Reconnect already scheduled; awaiting retry', 'info');
        return;
      }
      if (!isAppActive) {
        log('App inactive, delaying reconnection', 'info');
        return;
      }

      wsReconnectAttempts++;
      const backoffTime = WS_RECONNECT_BASE_INTERVAL * Math.pow(2, wsReconnectAttempts - 1);

      log(`Reconnecting... (${wsReconnectAttempts}/${WS_MAX_RECONNECT_ATTEMPTS}) in ${backoffTime}ms`, 'info');
      // ✨ SEAMLESS: Don't update status during WebSocket reconnect - keep as "Connected"

      notifyNative('reconnecting', {
        attempt: wsReconnectAttempts,
        maxAttempts: WS_MAX_RECONNECT_ATTEMPTS
      });

      wsReconnectTimer = setTimeout(() => {
        wsReconnectTimer = null;
        connectWebSocket();
      }, backoffTime);
    }

    // ========================================================================
    // SEND WEBSOCKET MESSAGE (with safety checks)
    // ========================================================================
    function sendWebSocketMessage(message) {
      if (!ws) {
        log('WebSocket not initialized', 'error');
        return false;
      }

      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
        return true;
      } else if (ws.readyState === WebSocket.CONNECTING) {
        // ✨ Queue message when WebSocket is connecting
        log(`WebSocket CONNECTING - queueing ${message.type} message`, 'info');
        wsMessageQueue.push(message);
        return true; // Will be sent when connection opens
      } else {
        log(`Cannot send - WebSocket state: ${ws.readyState}`, 'error');
        return false;
      }
    }

    /**
     * CRITICAL FIX: Send leave-call via HTTP POST
     * Most reliable method when WebSocket is down
     * Uses the signaling server's HTTP endpoint
     */
    function sendLeaveCallViaHTTP(callId, userId, reason) {
      try {
        log('🚨 Sending leave-call via HTTP POST...', 'info');

        // Extract base URL from WebSocket URL (wss://domain:port -> https://domain:port)
        const wsUrl = new URL(WS_URL);
        const httpUrl = `${wsUrl.protocol === 'wss:' ? 'https:' : 'http:'}//${wsUrl.host}/api/leave-call`;

        fetch(httpUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            callId: callId,
            userId: userId,
            reason: reason
          }),
          // Don't wait for response - fire and forget
          keepalive: true
        }).then(() => {
          log('✅ Leave-call sent via HTTP successfully', 'success');
        }).catch((error) => {
          log(`⚠️ HTTP leave-call failed: ${error.message}`, 'error');
        });
      } catch (error) {
        log(`❌ Failed to send HTTP leave-call: ${error.message}`, 'error');
      }
    }

    /**
     * CRITICAL FIX: Emergency leave notification
     * Attempts to create a new WebSocket connection just to send leave-call message
     * This ensures the doctor is notified even if the patient's WS connection failed
     */
    function attemptEmergencyLeaveNotification(leaveMessage) {
      try {
        log('🚨 Attempting emergency leave notification via new WebSocket...', 'warning');

        const emergencyWs = new WebSocket(WS_URL);

        // Set timeout to prevent hanging
        const emergencyTimeout = setTimeout(() => {
          if (emergencyWs.readyState !== WebSocket.CLOSED) {
            log('⚠️ Emergency WS timeout - closing', 'error');
            emergencyWs.close();
          }
        }, 3000); // 3 second timeout

        emergencyWs.onopen = () => {
          log('🚨 Emergency WS connected - sending register + leave-call', 'info');

          // First register
          const registerMsg = {
            type: 'register',
            userId: patientId,
            callId: callId
          };
          emergencyWs.send(JSON.stringify(registerMsg));

          // Then send leave-call after short delay
          setTimeout(() => {
            if (emergencyWs.readyState === WebSocket.OPEN) {
              emergencyWs.send(JSON.stringify(leaveMessage));
              log('✅ Emergency leave-call sent successfully', 'success');

              // Close after sending
              setTimeout(() => {
                emergencyWs.close();
                clearTimeout(emergencyTimeout);
              }, 100);
            }
          }, 100); // Wait 100ms for registration
        };

        emergencyWs.onerror = (error) => {
          log(`❌ Emergency WS error: ${error}`, 'error');
          clearTimeout(emergencyTimeout);
        };

        emergencyWs.onclose = () => {
          clearTimeout(emergencyTimeout);
        };
      } catch (error) {
        log(`❌ Failed to create emergency WebSocket: ${error.message}`, 'error');
      }
    }

    // ========================================================================
    // HANDLE SIGNALING MESSAGES
    // ========================================================================
    async function handleSignalingMessage(message) {
      try {
          switch (message.type) {
            case 'registered': {
              if (!shouldAttemptRecovery() || callFinalized) {
                log('Ignoring register acknowledgement - call not eligible', 'info');
                break;
              }
              log(`Registered with server as ${message.role || 'unknown'}`, 'success');
              if (message.role === 'patient') {
                if (message.ready === false) {
                  waitingForDoctor = true;
                  updateStatus('Waiting for doctor to join...', 'connecting');
                  log('Doctor not yet connected - deferring offer creation', 'info');
                  showToast('Waiting for doctor to join...', 'info');
                } else {
                  waitingForDoctor = false;
                  updateStatus('Creating offer...', 'connecting');
                  await createAndSendOffer();
                }
              }
              break;
            }

            case 'doctor-ready':
              if (!shouldAttemptRecovery() || callFinalized) {
                break;
              }
              if (offerSent) {
                log('Doctor-ready received but offer already sent', 'info');
                break;
              }
              waitingForDoctor = false;
              updateStatus('Creating offer...', 'connecting');
              log('Doctor confirmed ready - creating offer now', 'info');
              await createAndSendOffer();
              break;

            case 'answer':
              log('Received answer from doctor', 'receive');
              await handleAnswer(message.answer);
              break;

          case 'ice-candidate':
            log('Received ICE candidate', 'receive');
            await handleIceCandidate(message.candidate);
            break;

          case 'call-ended':
            log(`Call ended by ${message.endedBy}: ${message.reason}`, 'info');
        callFinalized = true;
        offerSent = false;
        waitingForDoctor = false;
            notifyNative('call_ended', {
              reason: message.reason,
              endedBy: message.endedBy
            });
            cleanup();
            updateStatus('Call ended', 'error');
            showToast('Call has ended', 'info', 3000);
            setTimeout(() => window.close(), 1200);
            break;

          case 'error':
            log(`Server error: ${message.error}`, 'error');
            updateStatus('Error: ' + message.error, 'error');
            showToast(`Server error: ${message.error}`, 'error');
            notifyNative('server_error', { error: message.error });
            break;

          default:
            log(`Unknown message type: ${message.type}`, 'info');
        }
      } catch (error) {
        log(`Error handling message: ${error.message}`, 'error');
      }
    }

    // ========================================================================
    // CREATE AND SEND OFFER
    // ========================================================================
    async function createAndSendOffer() {
        if (offerSent) {
          log('Offer already sent - skipping duplicate request', 'info');
          return;
        }
        if (callFinalized || !shouldAttemptRecovery()) {
          log('Skipping offer creation - call not eligible', 'info');
          return;
        }
        try {
          if (!pc) {
          throw new Error('Peer connection not initialized');
        }

        log('Creating WebRTC offer...', 'info');
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true
        });

        await pc.setLocalDescription(offer);
        log('Local description set (offer)', 'success');

        const msg = {
          type: 'offer',
          offer: offer,
          callId: callId,
          from: patientId
        };

          if (sendWebSocketMessage(msg)) {
            log('SEND: offer', 'send');
            updateStatus('Waiting for doctor...', 'connecting');
            offerSent = true;
            waitingForDoctor = false;
          } else {
            throw new Error('Failed to send offer');
          }

        } catch (error) {
        log(`Error creating offer: ${error.message}`, 'error');
        updateStatus('Error creating offer', 'error');
        showErrorModal(
          'Connection Setup Failed',
          'Unable to create connection offer. Please refresh and try again.',
          '❌'
        );
        notifyNative('error', {
          type: 'offer_creation_failed',
          message: error.message
        });
      }
    }

    // ========================================================================
    // HANDLE ANSWER
    // ========================================================================
    async function handleAnswer(answer) {
      try {
        if (!pc) {
          throw new Error('Peer connection not initialized');
        }

        await pc.setRemoteDescription(new RTCSessionDescription(answer));
        log('Remote description set (answer)', 'success');
        updateStatus('Connecting...', 'connecting');

      } catch (error) {
        log(`Error handling answer: ${error.message}`, 'error');
        notifyNative('error', {
          type: 'answer_handling_failed',
          message: error.message
        });
      }
    }

    // ========================================================================
    // HANDLE ICE CANDIDATE
    // ========================================================================
    async function handleIceCandidate(candidate) {
      try {
        if (!pc) {
          throw new Error('Peer connection not initialized');
        }

        await pc.addIceCandidate(new RTCIceCandidate(candidate));
        log('ICE candidate added', 'success');

      } catch (error) {
        log(`Error adding ICE candidate: ${error.message}`, 'error');
      }
    }

    // ========================================================================
    // END CALL
    // ========================================================================
    function endCall(reason = 'patient_ended') {
      if (callFinalized) {
        log(`Ignoring endCall(${reason}) - call already finalised`, 'info');
        return;
      }

      callFinalized = true;
      stopCallTimer();
      log(`Ending call (reason=${reason})`, 'info');

      // STEP 1: Show ending UI immediately
      const videoGrid = document.getElementById('video-grid');
      if (videoGrid) {
        videoGrid.classList.add('ending');
      }

      // STEP 2: Stop local tracks (camera turns off)
      if (localStream) {
        localStream.getTracks().forEach(track => {
          track.stop();
          log(`🛑 Stopped ${track.kind} track - ${track.kind === 'video' ? 'camera off' : 'mic off'}`, 'info');
        });
      }

      // STEP 3: Clear video elements
      const localVideoEl = document.getElementById('local-video');
      const remoteVideoEl = document.getElementById('remote-video');
      if (localVideoEl) localVideoEl.srcObject = null;
      if (remoteVideoEl) remoteVideoEl.srcObject = null;

      // STEP 4: Send WebSocket message (CRITICAL FIX: Force send even if WS disconnected)
      const msg = {
        type: 'leave-call',
        callId: callId,
        userId: patientId,
        reason: reason
      };

      // CRITICAL FIX: Try multiple methods to ensure doctor is notified
      const messageSent = sendWebSocketMessage(msg);
      if (messageSent) {
        log('✅ SEND: leave-call via WebSocket (sent successfully)', 'send');
      } else {
        log('⚠️ WebSocket unavailable - using emergency notification methods', 'warning');

        // Method 1: Try emergency WebSocket connection
        attemptEmergencyLeaveNotification(msg);

        // Method 2: Send via HTTP POST as backup (most reliable)
        sendLeaveCallViaHTTP(callId, patientId, reason);
      }

      // STEP 5: Notify native layer
      const elapsedSeconds = callStartTime ? Math.floor((Date.now() - callStartTime) / 1000) : 0;
      notifyNative('user_ended_call', {
        callId,
        duration: elapsedSeconds,
        reason
      });

      // STEP 6: Wait 1 second for animation, then cleanup
      setTimeout(() => {
        cleanup();

        const isTimeout = reason === 'duration_expired';
        const statusText = isTimeout ? 'Session complete' : 'Call ended';
        const statusClass = isTimeout ? 'connected' : 'error';
        updateStatus(statusText, statusClass);

        setTimeout(() => {
          window.close();
        }, 1200);
      }, 1000);
    }

    // ========================================================================
    // CLEANUP
    // ========================================================================
    function cleanup() {
      log('Cleaning up resources...', 'info');

      // Stop freeze frame system
      stopFrameCapture();
      hideFreezeFrame();
      lastGoodFrame = null;
      remoteVideoTrack = null;
      remoteVideoReadySent = false;
      if (remoteVideoReadyRetryTimer) {
        clearTimeout(remoteVideoReadyRetryTimer);
        remoteVideoReadyRetryTimer = null;
      }

      callFinalized = true;
      stopCountdownTimer({ preserveValue: false });
      stopNetworkMonitor();
      stopAudioLevelMonitor();
      stopBatteryMonitor();
      hideDiagnosticsPanel();
      lastVideoRtpStats = null;
      wsReconnectAttempts = 0;
      lastInboundVideoStats = { framesDecoded: null, framesReceived: null, timestamp: 0 };
      inboundVideoReportStatus = 'unknown';

      if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
      }

      if (durationInterval) {
        clearInterval(durationInterval);
        durationInterval = null;
      }

      if (localStream) {
        localStream.getTracks().forEach(track => {
          try {
            track.stop();
            log(`Stopped ${track.kind} track`, 'info');
          } catch (e) {
            log(`Error stopping track: ${e.message}`, 'error');
          }
        });
        localStream = null;
      }

      if (pc) {
        try {
          pc.close();
          pc = null;
          log('Peer connection closed', 'info');
        } catch (e) {
          log(`Error closing peer connection: ${e.message}`, 'error');
        }
      }

      if (ws) {
        try {
          ws.close(1000, 'Call ended normally');
          ws = null;
          log('WebSocket closed', 'info');
        } catch (e) {
          log(`Error closing WebSocket: ${e.message}`, 'error');
        }
      }

      // Clear message and ICE candidate queues
      if (wsMessageQueue.length > 0) {
        log(`🗑️ Clearing ${wsMessageQueue.length} queued messages`, 'info');
        wsMessageQueue = [];
      }
      if (iceCandidateQueue.length > 0) {
        log(`🗑️ Clearing ${iceCandidateQueue.length} buffered ICE candidates`, 'info');
        iceCandidateQueue = [];
      }

      notifyNative('cleanup_complete', { callId });
    }

    // ========================================================================
    // DURATION TIMER
    // ========================================================================
    
