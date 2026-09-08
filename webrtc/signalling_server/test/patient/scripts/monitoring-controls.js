function shouldAttemptRecovery() {
      if (callFinalized) {
        return false;
      }
      if (callDeadlineEpoch === null) {
        return true;
      }
      return Date.now() < callDeadlineEpoch;
    }

    // ========================================================================
    // ADAPTIVE BITRATE CONTROL (Bad Network Resilience)
    // ========================================================================

    /**
     * WhatsApp-Style Adaptive Bitrate Control (STABILITY FIX)
     * - Realistic thresholds matching real-world networks
     * - CBR (Constant Bitrate) mode for stability
     * - Slower adaptation (3000ms) to prevent notification spam
     * - Smart notification debouncing (only notify on stable changes)
     * - Simplified 3 quality levels: good/fair/audio-only
     */
    async function adaptBitrate(rttMs, lossPercent) {
      if (!pc) return;

      const now = Date.now();
      // STABILITY FIX: Slower adaptation to prevent oscillation (3000ms not 500ms)
      if (now - lastBitrateAdjustment < 3000) return;

      const senders = pc.getSenders();
      const videoSender = senders.find(s => s.track && s.track.kind === 'video');

      if (!videoSender || !videoSender.track) return;

      try {
        const parameters = videoSender.getParameters();
        if (!parameters.encodings || parameters.encodings.length === 0) {
          parameters.encodings = [{}];
        }

        let newBitrate = currentBitrateLimit;
        let newQuality = currentVideoQuality;

        // ========================================================================
        // STABILITY FIX: Realistic WhatsApp-Style Thresholds (3 Quality Levels)
        // ========================================================================
        // These thresholds match real-world network conditions where WhatsApp works clean
        // RELAXED THRESHOLDS to prevent aggressive disconnections on stable networks

        // AUDIO-ONLY: Only on VERY severe degradation (RTT > 1000ms or Loss > 20%)
        if (rttMs > 1000 || lossPercent > 20) {
          newBitrate = 0; // Will be handled by pause logic
          newQuality = 'audio-only';
          log(`⚠️ SEVERE NETWORK - Audio-only mode (RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(1)}%)`, 'error');

          // Show freeze frame only on VERY SEVERE degradation
          if (rttMs > 1000 || lossPercent > 20) {
            showFreezeFrame();
          }
        }
        // FAIR QUALITY: 150 kbps (RTT 250-500ms or Loss 5-10%)
        else if (rttMs > 250 || lossPercent > 5) {
          newBitrate = WHATSAPP_BITRATES.fair; // 150 kbps
          newQuality = 'fair';
          log(`⬇️ Fair quality - ${(newBitrate/1000).toFixed(0)} kbps (RTT: ${rttMs}ms)`, 'info');

          // Hide freeze frame - fair quality is still watchable
          if (isVideoFrozen) {
            hideFreezeFrame();
          }
        }
        // GOOD QUALITY: 300 kbps (Default - RTT < 250ms, Loss < 5%)
        else {
          newBitrate = WHATSAPP_BITRATES.good; // 300 kbps
          newQuality = 'good';

          // Hide freeze frame - good quality
          if (isVideoFrozen) {
            hideFreezeFrame();
          }
        }

        // Always hide freeze frame if network is acceptable (RTT < 400ms, loss < 8%)
        if (rttMs < 400 && lossPercent < 8 && isVideoFrozen) {
          hideFreezeFrame();
        }

        // Apply bitrate change with CBR (Constant Bitrate) mode
        if (newBitrate !== currentBitrateLimit && newQuality !== 'audio-only') {
          // WhatsApp CBR Strategy: minBitrate = 80% of maxBitrate
          parameters.encodings[0].maxBitrate = newBitrate;
          parameters.encodings[0].minBitrate = Math.floor(newBitrate * 0.8); // Force CBR

          await videoSender.setParameters(parameters);
          currentBitrateLimit = newBitrate;
          lastBitrateAdjustment = now;
        }

        // ========================================================================
        // SMART NOTIFICATION DEBOUNCING (Prevent Spam)
        // ========================================================================
        // Only notify user if:
        // 1. Quality has been stable for 5+ seconds (prevents oscillation notifications)
        // 2. At least 15 seconds since last notification (rate limiting)
        // 3. Quality actually changed from last notified level

        if (currentVideoQuality !== newQuality) {
          // Quality changed - start stability timer
          currentVideoQuality = newQuality;
          qualityStableTime = now;
        } else if (qualityStableTime && (now - qualityStableTime >= QUALITY_STABLE_DURATION)) {
          // Quality has been stable for 5+ seconds
          const timeSinceLastNotification = lastQualityNotification ? (now - lastQualityNotification) : Infinity;

          if (timeSinceLastNotification >= MIN_NOTIFICATION_INTERVAL && lastNotifiedQuality !== newQuality) {
            // Show notification only if enough time passed and quality is different
            const qualityLabels = {
              'good': 'Good Quality',
              'fair': 'Fair Quality',
              'audio-only': 'Audio Only'
            };

            // Only show notification for significant changes (not good<->fair oscillation)
            const significantChange = (lastNotifiedQuality === 'audio-only' || newQuality === 'audio-only');

            if (significantChange || lastNotifiedQuality === null) {
              showToast(`Video: ${qualityLabels[newQuality]}`, 'info', 2000);
              lastQualityNotification = now;
              lastNotifiedQuality = newQuality;
            }

            qualityStableTime = null; // Reset stability timer
          }
        }

        // Handle audio-only mode separately
        if (newQuality === 'audio-only' && !videoCurrentlyPaused) {
          console.log(`🚨 STABILITY DEBUG: About to pause video - RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(2)}%, Quality: ${newQuality}`);
          await handleSevereCongestion(lossPercent, rttMs);
        } else if (newQuality !== 'audio-only' && videoCurrentlyPaused) {
          // Auto-resume video when network recovers
          console.log(`✅ STABILITY DEBUG: About to resume video - RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(2)}%, Quality: ${newQuality}`);
          await resumeVideoAfterCongestion();
        }

        // Also adjust frame rate
        await adjustFrameRate(rttMs, lossPercent);

      } catch (error) {
        log(`Bitrate adaptation failed: ${error.message}`, 'error');
      }
    }

    /**
     * Pause video completely on severe congestion to preserve audio quality
     */
    async function handleSevereCongestion(lossPercent, rttMs) {
      if (!videoCurrentlyPaused) {
        const videoTrack = localStream?.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.enabled = false;
          videoCurrentlyPaused = true;
          currentVideoQuality = 'audio-only';
          log('⚠️ VIDEO PAUSED - Severe network congestion detected', 'error');
          showToast('Video paused to maintain audio quality', 'warning', 5000);

          // Notify user prominently
          const statusDot = document.querySelector('.status-dot-overlay');
          if (statusDot) {
            statusDot.classList.add('error');
            statusDot.classList.remove('connecting');
          }
        }
      }
    }

    /**
     * Resume video when network conditions improve
     */
    async function resumeVideoAfterCongestion() {
      if (videoCurrentlyPaused) {
        const videoTrack = localStream?.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.enabled = true;
          videoCurrentlyPaused = false;
          log('✅ VIDEO RESUMED - Network recovered', 'success');
          showToast('Video quality restored', 'success', 3000);

          // ✨ IMPORTANT: Also hide freeze frame when video resumes
          hideFreezeFrame();

          // Update status indicator
          const statusDot = document.querySelector('.status-dot-overlay');
          if (statusDot) {
            statusDot.classList.remove('error');
          }
        }
      }
    }

    /**
     * Dynamically adjust frame rate based on network conditions
     * STABILITY FIX: Match realistic thresholds
     */
    async function adjustFrameRate(rttMs, lossPercent) {
      const videoTrack = localStream?.getVideoTracks()[0];
      if (!videoTrack) return;

      let targetFps = 30;

      // Only reduce frame rate on SEVERE degradation
      if (rttMs > 400 || lossPercent > 8) {
        targetFps = 15; // Severe degradation
      } else if (rttMs > 300 || lossPercent > 5) {
        targetFps = 24; // Moderate degradation
      }

      try {
        await videoTrack.applyConstraints({
          frameRate: { ideal: targetFps, max: targetFps }
        });
      } catch (error) {
        // Frame rate adjustment is best-effort, don't spam errors
      }
    }

    /**
     * Prioritize audio over video with fixed high-quality bitrate
     */
    async function prioritizeAudio() {
      if (!pc) return;

      const senders = pc.getSenders();

      for (const sender of senders) {
        if (!sender.track) continue;

        const parameters = sender.getParameters();
        if (!parameters.encodings || parameters.encodings.length === 0) {
          parameters.encodings = [{}];
        }

        if (sender.track.kind === 'audio') {
          // Ensure audio always gets stable bitrate (WhatsApp-style CBR mode)
          parameters.encodings[0].maxBitrate = 64000;  // 64 kbps for Opus (match doctor)
          parameters.encodings[0].minBitrate = 51200;  // 51 kbps min (CBR mode - prevents explosion)
          parameters.encodings[0].priority = 'high';   // WebRTC priority hint
          parameters.encodings[0].networkPriority = 'high';

          await sender.setParameters(parameters);
          log('✅ Audio prioritized: 64 kbps (CBR mode), high priority', 'success');

        } else if (sender.track.kind === 'video') {
          // Video gets lower priority
          parameters.encodings[0].priority = 'medium';
          parameters.encodings[0].networkPriority = 'medium';

          await sender.setParameters(parameters);
        }
      }
    }

    /**
     * Estimate available bandwidth using WebRTC stats
     */
    async function estimateBandwidth() {
      if (!pc) return null;

      const stats = await pc.getStats(null);
      let availableOutgoingBitrate = null;
      let actualBitrate = null;

      stats.forEach(report => {
        // Get available bandwidth from ICE candidate pair
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          availableOutgoingBitrate = report.availableOutgoingBitrate;
        }

        // Calculate actual sending bitrate from outbound-rtp
        if (report.type === 'outbound-rtp' && report.kind === 'video') {
          if (report.bytesSent && lastBytesSent !== null) {
            const bytesDelta = report.bytesSent - lastBytesSent;
            const timeDelta = (report.timestamp - lastBytesTimestamp) / 1000; // Convert to seconds
            actualBitrate = (bytesDelta * 8) / timeDelta; // bits per second
          }
          lastBytesSent = report.bytesSent;
          lastBytesTimestamp = report.timestamp;
        }
      });

      // Detect congestion
      if (availableOutgoingBitrate && actualBitrate) {
        const utilization = (actualBitrate / availableOutgoingBitrate) * 100;

        if (utilization > 90) {
          log(`⚠️ Bandwidth congestion: ${utilization.toFixed(0)}% utilized`, 'warning');
        }
      }

      return { availableOutgoingBitrate, actualBitrate };
    }

    /**
     * Recreate peer connection from scratch as last resort
     */
    async function recreatePeerConnection() {
      if (peerConnectionRecreationCount >= MAX_PC_RECREATIONS) {
        log('Max peer connection recreations reached - ending call', 'error');
        showErrorModal(
          'Connection Failed',
          'Unable to establish stable connection after multiple attempts. Please try again later.',
          '❌'
        );
        endCall('pc_recreation_failed');
        return;
      }

      peerConnectionRecreationCount++;
      log(`Recreating peer connection (attempt ${peerConnectionRecreationCount}/${MAX_PC_RECREATIONS})`, 'warning');
      showToast(`Resetting connection (attempt ${peerConnectionRecreationCount})`, 'warning', 3000);

      try {
        // Close existing connection
        if (pc) {
          pc.close();
          pc = null;
        }

        // Recreate peer connection
        setupPeerConnection();

        // Recreate offer
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWebSocketMessage({ type: 'offer', offer });
        log('Sent new offer after peer connection recreation', 'success');

      } catch (error) {
        log(`Peer connection recreation failed: ${error.message}`, 'error');
        showErrorModal(
          'Connection Error',
          'Failed to reset connection. Please end the call and try again.',
          '❌'
        );
        endCall('pc_recreation_error');
      }
    }

    /**
     * Enhanced WebSocket reconnection with exponential backoff
     */
    async function attemptWebSocketReconnect() {
      if (callFinalized || reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        log('Max reconnection attempts reached or call ended', 'error');
        showErrorModal(
          'Connection Lost',
          'Unable to reconnect after multiple attempts. Please check your internet connection.',
          '📡'
        );
        endCall('max_reconnect_attempts');
        return;
      }

      reconnectAttempts++;
      const delay = Math.min(30000, BASE_RECONNECT_DELAY * Math.pow(2, reconnectAttempts - 1));

      log(`WebSocket reconnection attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS} in ${delay}ms`, 'warning');
      showToast(`Reconnecting... (attempt ${reconnectAttempts})`, 'warning', delay);

      setTimeout(async () => {
        try {
          // Close existing WebSocket
          if (ws) {
            ws.close();
            ws = null;
          }

          // Reconnect
          await connectToSignalingServer();

          // Re-register
          const registerMsg = {
            type: 'register',
            userId: patientId,
            callId: callId
          };
          sendWebSocketMessage(registerMsg);
          log('WebSocket re-registered after reconnection', 'success');

          // Reset counter on success
          reconnectAttempts = 0;
          showToast('Connection restored', 'success', 2000);

        } catch (error) {
          log(`Reconnection attempt ${reconnectAttempts} failed: ${error.message}`, 'error');
          // Try again with longer backoff
          attemptWebSocketReconnect();
        }
      }, delay);
    }

    
