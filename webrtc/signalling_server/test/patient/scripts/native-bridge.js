const NativeBridge = {
      send: function(action, data = {}) {
        const message = {
          action,
          data,
          timestamp: Date.now(),
          callId: callId
        };

        // iOS WKWebView bridge
        if (window.webkit &&
            window.webkit.messageHandlers &&
            window.webkit.messageHandlers.nativeApp) {
          try {
            window.webkit.messageHandlers.nativeApp.postMessage(message);
            log(`Native(iOS): ${action}`, 'info');
            return true;
          } catch (e) {
            console.error('iOS bridge error:', e);
          }
        }

        // Android WebView bridge
        if (window.AndroidBridge &&
            typeof window.AndroidBridge.postMessage === 'function') {
          try {
            window.AndroidBridge.postMessage(JSON.stringify(message));
            log(`Native(Android): ${action}`, 'info');
            return true;
          } catch (e) {
            console.error('Android bridge error:', e);
          }
        }

        // Browser fallback (for testing with native-layer.html)
        console.log('[NativeBridge]', message);
        return false;
      },

      isNative: function() {
        return !!(
          (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nativeApp) ||
          (window.AndroidBridge && typeof window.AndroidBridge.postMessage === 'function')
        );
      }
    };

    function notifyNative(event, data = {}) {
      return NativeBridge.send(event, data);
    }

    function debugVideo(tag, data = {}) {
      const payload = {
        timestamp: new Date().toISOString(),
        callId: typeof callId === 'string' ? callId : null,
        documentHidden: typeof document !== 'undefined' ? document.hidden : null,
        ...data
      };
      return notifyNative(`DEBUG_VIDEO_${tag}`, payload);
    }

    // ========================================================================
    // URL PARAMETER PARSING
    // ========================================================================
    

// NATIVE-TRIGGERED REMOTE PLAYBACK (iOS autoplay workaround)
  // ========================================================================
  window.CallApp = window.CallApp || {};

  window.CallApp.forceRemotePlayback = function(trigger = 'native_force_playback') {
    debugVideo('FORCE_PLAYBACK_HOOK_INVOCATION', {
      trigger,
      remoteMediaStreamExists: !!remoteMediaStream,
      remoteStreamTrackKinds: remoteMediaStream ? remoteMediaStream.getTracks().map(t => t.kind) : null
    });
    notifyNative('force_remote_playback_invoked', {
      trigger,
      hasRemoteStream: !!remoteMediaStream
    });

    const remoteVideo = document.getElementById('remoteVideo');
    if (!remoteVideo) {
      debugVideo('FORCE_PLAYBACK_SKIPPED', {
        trigger,
        reason: 'missing_remote_element'
      });
      notifyNative('force_remote_playback_skipped', {
        trigger,
        reason: 'missing_remote_element'
      });
      return;
    }

    if (!remoteVideo.srcObject &&
        remoteMediaStream &&
        typeof remoteMediaStream.getTracks === 'function' &&
        remoteMediaStream.getTracks().length > 0) {
      remoteVideo.srcObject = remoteMediaStream;
      log('Reattached remote stream before forced playback', 'info');
    }

    if (!remoteVideo.srcObject) {
      debugVideo('FORCE_PLAYBACK_SKIPPED', {
        trigger,
        reason: 'missing_srcObject',
        readyState: remoteVideo.readyState
      });
      notifyNative('force_remote_playback_skipped', {
        trigger,
        reason: 'missing_srcObject',
        readyState: remoteVideo.readyState
      });
      return;
    }

    const targetMutedState = userExpectsRemoteAudioMuted();
    const restoreRemoteMuteState = () => {
      remoteVideo.muted = targetMutedState;
    };
    const onPlaying = () => {
      remoteVideo.removeEventListener('playing', onPlaying);
      restoreRemoteMuteState();
    };
    remoteVideo.addEventListener('playing', onPlaying);
    remoteVideo.muted = true;

    debugVideo('FORCE_PLAYBACK_REQUEST', {
      trigger,
      remoteVideoPaused: remoteVideo.paused,
      remoteVideoReadyState: remoteVideo.readyState
    });
    notifyNative('force_remote_playback_request', {
      trigger,
      readyState: remoteVideo.readyState,
      paused: remoteVideo.paused
    });

    attemptRemoteVideoPlayback(trigger);
  };

    function canNotifyRemoteVideoReady() {
      const remoteVideo = document.getElementById('remoteVideo');
      if (!remoteVideo || !remoteMediaStream) {
        return false;
      }
      if (remoteVideo.srcObject !== remoteMediaStream) {
        return false;
      }
      const hasLiveTrack = remoteMediaStream.getVideoTracks().some(track => track.readyState === 'live');
      return hasLiveTrack && remoteVideo.readyState >= 2;
    }

    function scheduleRemoteVideoReadyRetry(trigger = 'retry', delay = 200) {
      if (remoteVideoReadySent) {
        return;
      }
      if (remoteVideoReadyRetryTimer) {
        clearTimeout(remoteVideoReadyRetryTimer);
      }
      remoteVideoReadyRetryTimer = setTimeout(() => {
        remoteVideoReadyRetryTimer = null;
        tryNotifyRemoteVideoReady(`${trigger}_timer`);
      }, delay);
    }

    function tryNotifyRemoteVideoReady(trigger = 'unknown') {
      if (remoteVideoReadySent) {
        return;
      }

      if (!canNotifyRemoteVideoReady()) {
        const remoteVideo = document.getElementById('remoteVideo');
        debugVideo('REMOTE_VIDEO_READY_PENDING', {
          trigger,
          hasRemoteStream: !!remoteMediaStream,
          videoReadyState: remoteVideo ? remoteVideo.readyState : null,
          streamTrackKinds: remoteMediaStream ? remoteMediaStream.getTracks().map(t => `${t.kind}:${t.readyState}`) : null
        });
        notifyNative('remote_video_ready_pending', {
          trigger,
          hasRemoteStream: !!remoteMediaStream,
          videoReadyState: remoteVideo ? remoteVideo.readyState : null,
          muted: remoteVideo ? remoteVideo.muted : null
        });
        scheduleRemoteVideoReadyRetry(trigger);
        return;
      }

      remoteVideoReadySent = true;
      if (remoteVideoReadyRetryTimer) {
        clearTimeout(remoteVideoReadyRetryTimer);
        remoteVideoReadyRetryTimer = null;
      }

      const remoteVideo = document.getElementById('remoteVideo');
      debugVideo('REMOTE_VIDEO_READY_EMITTED', {
        trigger,
        videoReadyState: remoteVideo ? remoteVideo.readyState : null,
        streamTrackKinds: remoteMediaStream ? remoteMediaStream.getTracks().map(t => `${t.kind}:${t.readyState}`) : null
      });
      notifyNative('remote_video_ready_emitted', {
        trigger,
        readyState: remoteVideo ? remoteVideo.readyState : null,
        muted: remoteVideo ? remoteVideo.muted : null
      });
      remoteVideoStarted = true;
      hideRemotePlaceholder();
      revealRemoteVideoStage();
      if (!callTimerStarted) {
        startCallTimer();
      }
      notifyNative('remote_video_ready');
    }

    // ========================================================================
    // 
