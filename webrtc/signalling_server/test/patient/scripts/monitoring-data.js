function setupVideoTrackMonitoring() {
      if (!remoteVideoTrack) return;

      // Track muted = no video data coming through
      remoteVideoTrack.onmute = () => {
        log('🔇 Remote video track muted', 'warning');
        showFreezeFrame();
      };

      // Track unmuted = video data resumed
      remoteVideoTrack.onunmute = () => {
        log('🔊 Remote video track unmuted', 'info');
        // Don't hide immediately - wait for quality check
      };

      // Track ended = connection lost
      remoteVideoTrack.onended = () => {
        log('🔴 Remote video track ended', 'error');
        showFreezeFrame();
      };

      log('👁️ Video track monitoring setup', 'info');
    }

    // ========================================================================
    // TOAST NOTIFICATIONS
    // ========================================================================
    

async function startBatteryMonitor() {
      if ('getBattery' in navigator) {
        try {
          const battery = await navigator.getBattery();

          const checkBattery = () => {
            const warning = document.getElementById('batteryWarning');
            if (battery.level < 0.15 && !battery.charging) {
              warning.classList.add('visible');
              if (battery.level < 0.10) {
                showToast('Critical battery level! Call may disconnect.', 'error', 5000);
              }
            } else {
              warning.classList.remove('visible');
            }
          };

          checkBattery();
          battery.addEventListener('levelchange', checkBattery);
          battery.addEventListener('chargingchange', checkBattery);

          batteryCheckInterval = setInterval(checkBattery, 30000);
        } catch (error) {
          log('Battery monitoring not available', 'info');
        }
      }
    }

    function stopBatteryMonitor() {
      if (batteryCheckInterval) {
        clearInterval(batteryCheckInterval);
        batteryCheckInterval = null;
      }
    }

    // ========================================================================
    // SIGNAL STRENGTH BARS
    // ========================================================================
    

function detectConnectionType() {
      if ('connection' in navigator) {
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn) {
          const type = conn.effectiveType || conn.type || 'Unknown';
          document.getElementById('connectionType').textContent = type.toUpperCase();

          conn.addEventListener('change', () => {
            const newType = conn.effectiveType || conn.type || 'Unknown';
            document.getElementById('connectionType').textContent = newType.toUpperCase();
            showToast(`Connection changed to ${newType.toUpperCase()}`, 'info');
          });
        }
      }
    }

    // ========================================================================
    // COUNTDOWN ALERTS
    // ========================================================================
    function checkCountdownWarnings() {
      if (countdownRemaining !== null) {
        if (countdownRemaining <= 60 && !countdownWarningShown.oneMinute) {
          showToast('1 minute remaining in call', 'warning', 5000);
          countdownWarningShown.oneMinute = true;
          document.getElementById('countdown').classList.add('warning');
        }

        if (countdownRemaining <= 30 && !countdownWarningShown.thirtySeconds) {
          showToast('30 seconds remaining!', 'error', 5000);
          countdownWarningShown.thirtySeconds = true;
          document.getElementById('countdown').classList.add('danger');
        }
      }
    }

    // ========================================================================
    // DATA USAGE TRACKING
    // ========================================================================
    function updateDataUsage(stats) {
      let bytesReceived = 0;
      let bytesSent = 0;

      stats.forEach(report => {
        if (report.type === 'inbound-rtp') {
          bytesReceived += report.bytesReceived || 0;
        }
        if (report.type === 'outbound-rtp') {
          bytesSent += report.bytesSent || 0;
        }
      });

      totalBytesReceived = bytesReceived;
      totalBytesSent = bytesSent;

      const totalMB = ((bytesReceived + bytesSent) / (1024 * 1024)).toFixed(1);
      document.getElementById('dataUsed').textContent = totalMB + ' MB';

      // Update progress bar (assuming 100MB max for visualization)
      const progressPercent = Math.min((totalMB / 100) * 100, 100);
      document.getElementById('dataProgressFill').style.width = progressPercent + '%';
    }

    // ========================================================================
    // FPS COUNTER
    // ========================================================================
    function updateFPS() {
      fpsCounter++;
      const now = Date.now();
      const elapsed = now - lastFpsTime;

      if (elapsed >= 1000) {
        const fps = Math.round((fpsCounter * 1000) / elapsed);
        document.getElementById('fpsValue').textContent = fps;

        fpsCounter = 0;
        lastFpsTime = now;
      }
    }

    // ========================================================================
    // NATIVE BRIDGE COMMUNICATION
    // ========================================================================
    

function updateCountdownDisplay(value = countdownRemaining) {
      // Update old countdown (hidden but kept for compatibility)
      const countdownEl = document.getElementById('countdown');
      if (countdownEl) {
        if (value === null || value === undefined) {
          countdownEl.textContent = '--:--';
        } else {
          countdownEl.textContent = formatTime(value);
        }
      }

      // Update new overlay clock (split minutes/seconds)
      const minutesEl = document.getElementById('clockMinutes');
      const secondsEl = document.getElementById('clockSeconds');

      if (minutesEl && secondsEl) {
        if (value === null || value === undefined) {
          minutesEl.textContent = '--';
          secondsEl.textContent = '--';
          minutesEl.className = 'clock-minutes';
          secondsEl.className = 'clock-seconds';
        } else {
          const safeSeconds = Math.max(0, Math.floor(value));
          const minutes = Math.floor(safeSeconds / 60);
          const seconds = safeSeconds % 60;

          minutesEl.textContent = minutes.toString().padStart(2, '0');
          secondsEl.textContent = seconds.toString().padStart(2, '0');

          // Add warning/danger classes
          minutesEl.className = 'clock-minutes';
          secondsEl.className = 'clock-seconds';

          if (value <= 30) {
            minutesEl.classList.add('danger');
            secondsEl.classList.add('danger');
          } else if (value <= 60) {
            minutesEl.classList.add('warning');
            secondsEl.classList.add('warning');
          }
        }
      }

      checkCountdownWarnings();
    }

    function startCountdownTimer() {
      if (callDeadlineEpoch === null || countdownInterval) {
        return;
      }
      countdownRemaining = calculateCountdownRemaining();
      updateCountdownDisplay(countdownRemaining);
      countdownInterval = setInterval(() => {
        countdownRemaining = calculateCountdownRemaining();
        updateCountdownDisplay(countdownRemaining);
        if (countdownRemaining !== null && countdownRemaining <= 0) {
          resetCountdownInterval();
          handleCountdownExpired();
        }
      }, 1000);
    }

    function resetCountdownInterval() {
      if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
      }
    }

    function stopCountdownTimer(options = {}) {
      resetCountdownInterval();
      if (options.preserveValue === false) {
        countdownRemaining = null;
        callDeadlineEpoch = null;
      }
      updateCountdownDisplay(countdownRemaining);
    }

    function formatTime(totalSeconds) {
      if (typeof totalSeconds !== 'number' || !isFinite(totalSeconds)) {
        return '--:--';
      }
      const safeSeconds = Math.max(0, Math.floor(totalSeconds));
      const minutes = Math.floor(safeSeconds / 60);
      const seconds = safeSeconds % 60;
      return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }

    function startNetworkMonitor() {
      if (!pc || networkMonitorInterval) {
        return;
      }
      const indicator = document.getElementById('networkQuality');
      networkMonitorInterval = setInterval(async () => {
        if (!pc) {
          return;
        }
        try {
          const stats = await pc.getStats(null);
          const remoteVideo = document.getElementById('remoteVideo');
          let rttMs = null;
          let packetsLost = 0;
          let packetsTotal = 0;
          let videoOutboundReport = null;
          let inboundVideoReport = null;

          stats.forEach(report => {
            if (report.type === 'candidate-pair' && report.state === 'succeeded') {
              if (typeof report.currentRoundTripTime === 'number') {
                rttMs = report.currentRoundTripTime * 1000;
              } else if (typeof report.roundTripTime === 'number') {
                rttMs = report.roundTripTime * 1000;
              }
            }
            if (report.type === 'inbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
              const lost = report.packetsLost || 0;
              const received = report.packetsReceived || 0;
              packetsLost += lost;
              packetsTotal += lost + received;
              inboundVideoReport = report;
            }
            if (report.type === 'outbound-rtp' &&
                (report.kind === 'video' || report.mediaType === 'video') &&
                !report.isRemote) {
              videoOutboundReport = report;
            }

            // AUDIO FIX: Monitor audio outbound-rtp for packet transmission
            if (report.type === 'outbound-rtp' &&
                (report.kind === 'audio' || report.mediaType === 'audio') &&
                !report.isRemote) {
              const audioPackets = report.packetsSent || 0;
              const audioBytes = report.bytesSent || 0;

              // Only log if we detect a problem (0 packets)
              if (audioPackets === 0 && localStream) {
                console.error('❌ No audio packets sent! Checking track state...');
                const audioTrack = localStream.getAudioTracks()[0];
                if (audioTrack) {
                  console.log('Audio track state:', {
                    enabled: audioTrack.enabled,
                    muted: audioTrack.muted,
                    readyState: audioTrack.readyState,
                    label: audioTrack.label
                  });

                  // Try to fix by re-enabling the track
                  if (!audioTrack.enabled) {
                    console.warn('🔧 Re-enabling audio track...');
                    audioTrack.enabled = true;
                  }
                }
              }
            }
          });

          const lossPercent = packetsTotal > 0 ? (packetsLost / packetsTotal) * 100 : 0;
          updateNetworkIndicator(indicator, rttMs, lossPercent);
          updateCameraDiagnostics(videoOutboundReport, stats);
          updateDataUsage(stats);
          updateLatencyGraph(rttMs);
          updateFPS();

          // Update RTT and Packet Loss in diagnostics
          if (rttMs !== null) {
            document.getElementById('rttValue').textContent = Math.round(rttMs) + ' ms';
          }
          document.getElementById('packetLossValue').textContent = lossPercent.toFixed(1) + '%';

          // ✨ NETWORK ADAPTATION: Adapt bitrate based on network conditions
          if (rttMs !== null) {
            await adaptBitrate(rttMs, lossPercent);
            await estimateBandwidth(); // Also estimate bandwidth for congestion detection
          }

          if (inboundVideoReport) {
            const framesDecoded =
              typeof inboundVideoReport.framesDecoded === 'number'
                ? inboundVideoReport.framesDecoded
                : null;
            const framesReceived =
              typeof inboundVideoReport.framesReceived === 'number'
                ? inboundVideoReport.framesReceived
                : null;
            const bytesReceived = inboundVideoReport.bytesReceived ?? null;
            const now = Date.now();
            const changed =
              (framesDecoded !== null && framesDecoded !== lastInboundVideoStats.framesDecoded) ||
              (framesReceived !== null && framesReceived !== lastInboundVideoStats.framesReceived);

            if (inboundVideoReportStatus !== 'present') {
              inboundVideoReportStatus = 'present';
              debugVideo('INBOUND_VIDEO_REPORT_PRESENT');
            }

            if (changed && now - lastInboundVideoStats.timestamp >= 2000) {
              debugVideo('INBOUND_VIDEO_STATS', {
                framesDecoded,
                framesReceived,
                bytesReceived,
                rttMs,
                lossPercent,
                remoteVideoReadyState: remoteVideo ? remoteVideo.readyState : null,
                remoteVideoPaused: remoteVideo ? remoteVideo.paused : null,
                videoWidth: remoteVideo ? remoteVideo.videoWidth : null,
                videoHeight: remoteVideo ? remoteVideo.videoHeight : null
              });
              lastInboundVideoStats = {
                framesDecoded: framesDecoded ?? lastInboundVideoStats.framesDecoded,
                framesReceived: framesReceived ?? lastInboundVideoStats.framesReceived,
                timestamp: now
              };
            } else if (
              inboundVideoReportStatus === 'present' &&
              lastInboundVideoStats.framesDecoded !== null &&
              now - lastInboundVideoStats.timestamp >= 10000
            ) {
              debugVideo('INBOUND_VIDEO_STATS_STALLED', {
                framesDecoded,
                framesReceived,
                bytesReceived,
                rttMs,
                lossPercent,
                remoteVideoReadyState: remoteVideo ? remoteVideo.readyState : null,
                remoteVideoPaused: remoteVideo ? remoteVideo.paused : null,
                videoWidth: remoteVideo ? remoteVideo.videoWidth : null,
                videoHeight: remoteVideo ? remoteVideo.videoHeight : null
              });
              lastInboundVideoStats.timestamp = now;
            }
          } else if (inboundVideoReportStatus !== 'missing') {
            inboundVideoReportStatus = 'missing';
            debugVideo('INBOUND_VIDEO_REPORT_MISSING', {
              rttMs,
              lossPercent
            });
          }

        } catch (error) {
          log(`Network stats error: ${error.message}`, 'error');
          stopNetworkMonitor();
        }
      }, 3000);
    }

    function stopNetworkMonitor() {
      if (networkMonitorInterval) {
        clearInterval(networkMonitorInterval);
        networkMonitorInterval = null;
      }
      const indicator = document.getElementById('networkQuality');
      if (indicator) {
        indicator.className = 'network-indicator quality-unknown';
        indicator.textContent = 'Offline';
      }
      updateCameraDiagnostics(null, null);
      updateSignalBars('');
    }

    function updateNetworkIndicator(element, rttMs, lossPercent) {
      let qualityClass = 'quality-unknown';
      let label = 'Measuring...';
      let overlayClass = 'fair';

      // STABILITY FIX: Match thresholds with adaptBitrate() to prevent confusion
      if (rttMs !== null) {
        if (rttMs <= 250 && lossPercent < 5) {
          qualityClass = 'quality-good';
          overlayClass = 'excellent';
          label = `Good`;
        } else if (rttMs <= 1000 && lossPercent < 20) {
          qualityClass = 'quality-fair';
          overlayClass = 'good';
          label = `Fair`;
        } else {
          qualityClass = 'quality-poor';
          overlayClass = 'poor';
          label = `Poor`;
          // REMOVED: showToast spam on every poor network detection
        }
      }

      // Update old element (hidden but kept for compatibility)
      if (element) {
        element.className = `network-indicator ${qualityClass}`;
        element.textContent = rttMs ? `${label} (${Math.round(rttMs)}ms)` : label;
      }

      // Update new overlay elements
      const signalBarsOverlay = document.getElementById('signalBarsOverlay');
      if (signalBarsOverlay) {
        signalBarsOverlay.className = `signal-bars-overlay ${overlayClass}`;
      }

      const networkTextOverlay = document.getElementById('networkTextOverlay');
      if (networkTextOverlay && rttMs !== null) {
        networkTextOverlay.textContent = `${label} · ${Math.round(rttMs)}ms`;
      } else if (networkTextOverlay) {
        networkTextOverlay.textContent = label;
      }

      updateSignalBars(qualityClass);
    }

    

function calculateCountdownRemaining() {
      if (callFinalized || callDeadlineEpoch === null) {
        return countdownRemaining;
      }
      return Math.max(0, Math.ceil((callDeadlineEpoch - Date.now()) / 1000));
    }

    function handleCountdownExpired() {
      if (callFinalized) {
        return;
      }
      log('Call duration expired', 'info');
      const timeoutPayload = { callId, reason: 'duration_expired' };
      notifyNative('call_duration_expired', timeoutPayload);
      notifyNative('call_timeout', timeoutPayload);
      showToast('Call time has ended', 'info', 3000);
      endCall('duration_expired');
    }

    

function startAudioLevelMonitor() {
      if (!diagnosticsEnabled || !localStream || audioMeterAnimation) {
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        log('AudioContext unavailable; skipping mic diagnostics', 'error');
        return;
      }
      try {
        if (!audioContext) {
          audioContext = new AudioCtx();
        }
        if (audioContext.state === 'suspended') {
          audioContext.resume().catch(() => {});
        }
        audioSourceNode = audioContext.createMediaStreamSource(localStream);
        audioAnalyser = audioContext.createAnalyser();
        audioAnalyser.fftSize = 2048;
        audioSourceNode.connect(audioAnalyser);
        audioDataArray = new Uint8Array(audioAnalyser.fftSize);
      } catch (error) {
        log(`Unable to start audio analyser: ${error.message}`, 'error');
        stopAudioLevelMonitor();
        return;
      }

      const barEl = document.getElementById('micLevelBar');
      const valueEl = document.getElementById('micLevelValue');
      const audioYouBarOverlay = document.getElementById('audioYouBar');

      const update = () => {
        if (!audioAnalyser || !audioDataArray) {
          return;
        }
        audioAnalyser.getByteTimeDomainData(audioDataArray);
        let sumSquares = 0;
        for (let i = 0; i < audioDataArray.length; i++) {
          const normalized = (audioDataArray[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / audioDataArray.length);
        const levelPercent = Math.min(1, rms * 2);

        // Update old diagnostics bar (if visible)
        if (barEl) {
          barEl.style.width = `${(levelPercent * 100).toFixed(0)}%`;
        }
        if (valueEl) {
          valueEl.textContent = `${Math.round(levelPercent * 100)}%`;
        }

        // Update new overlay audio bar (your mic)
        if (audioYouBarOverlay) {
          audioYouBarOverlay.style.width = `${(levelPercent * 100).toFixed(0)}%`;
        }

        audioMeterAnimation = requestAnimationFrame(update);
      };
      audioMeterAnimation = requestAnimationFrame(update);
    }

    function stopAudioLevelMonitor() {
      if (audioMeterAnimation) {
        cancelAnimationFrame(audioMeterAnimation);
        audioMeterAnimation = null;
      }
      if (audioAnalyser) {
        try {
          audioAnalyser.disconnect();
        } catch (_) {}
        audioAnalyser = null;
      }
      if (audioSourceNode) {
        try {
          audioSourceNode.disconnect();
        } catch (_) {}
        audioSourceNode = null;
      }
      if (audioContext) {
        try {
          audioContext.close();
        } catch (_) {}
        audioContext = null;
      }
      audioDataArray = null;
      const barEl = document.getElementById('micLevelBar');
      const valueEl = document.getElementById('micLevelValue');
      const audioYouBarOverlay = document.getElementById('audioYouBar');
      if (barEl) {
        barEl.style.width = '0';
      }
      if (valueEl) {
        valueEl.textContent = '--';
      }
      if (audioYouBarOverlay) {
        audioYouBarOverlay.style.width = '0';
      }
    }

    // Simulate doctor's audio level (placeholder - would need remote stream audio analysis)
    function updateDoctorAudioLevel() {
      const audioDoctorBar = document.getElementById('audioDoctorBar');
      if (!audioDoctorBar || !pc) {
        return;
      }

      // TODO: In a full implementation, analyze remote audio stream
      // For now, show a subtle animation to indicate the feature is present
      const remoteVideo = document.getElementById('remoteVideo');
      if (remoteVideo && remoteVideo.srcObject) {
        const audioTracks = remoteVideo.srcObject.getAudioTracks();
        if (audioTracks.length > 0 && audioTracks[0].enabled && !audioTracks[0].muted) {
          // Show moderate level when doctor audio is active
          const simulatedLevel = 30 + Math.random() * 40; // 30-70%
          audioDoctorBar.style.width = `${simulatedLevel}%`;
        } else {
          audioDoctorBar.style.width = '0%';
        }
      }
    }

    // Update doctor audio level periodically
    setInterval(() => {
      if (pc && pc.connectionState === 'connected') {
        updateDoctorAudioLevel();
      }
    }, 200);

    // ========================================================================
    // FEATURE DETECTION
    // ========================================================================
    

function startDurationTimer() {
      if (durationInterval) return;

      callStartTime = Date.now();
      durationInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - callStartTime) / 1000);
        const minutes = Math.floor(elapsed / 60);
        const seconds = elapsed % 60;
        document.getElementById('duration').textContent =
          `${minutes}:${seconds.toString().padStart(2, '0')}`;
      }, 1000);
    }

    // ========================================================================
    // 
