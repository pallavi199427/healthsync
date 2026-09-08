function showToast(message, type = 'info', duration = 4000) {
      const container = document.getElementById('toastContainer');
      const toast = document.createElement('div');
      toast.className = `toast ${type}`;

      const icons = {
        success: '✓',
        error: '✕',
        warning: '⚠',
        info: 'ℹ'
      };

      toast.innerHTML = `
        <span class="toast-icon">${icons[type] || icons.info}</span>
        <span>${message}</span>
      `;

      container.appendChild(toast);

      setTimeout(() => {
        toast.style.animation = 'fadeOut 0.3s ease-out';
        setTimeout(() => toast.remove(), 300);
      }, duration);
    }

    // ========================================================================
    // ERROR MODAL
    // ========================================================================
    function showErrorModal(title, message, icon = '⚠️') {
      const modal = document.getElementById('errorModal');
      document.getElementById('errorTitle').textContent = title;
      document.getElementById('errorMessage').textContent = message;
      document.getElementById('errorIcon').textContent = icon;
      modal.classList.add('visible');
    }

    function closeErrorModal() {
      document.getElementById('errorModal').classList.remove('visible');
    }

    function retryConnection() {
      closeErrorModal();
      showToast('Reconnecting...', 'info');
      if (ws && ws.readyState !== WebSocket.OPEN) {
        attemptWebSocketReconnect();
      } else if (pc && pc.connectionState === 'failed') {
        pc.restartIce();
      }
    }

    // ========================================================================
    // PROGRESS BAR
    // ========================================================================
    function showConnectionProgress() {
      const progress = document.getElementById('connectionProgress');
      const bar = document.getElementById('progressBar');
      progress.classList.add('active');

      let width = 0;
      const interval = setInterval(() => {
        width += Math.random() * 15;
        if (width > 90) width = 90;
        bar.style.width = width + '%';
      }, 500);

      return () => {
        clearInterval(interval);
        bar.style.width = '100%';
        setTimeout(() => {
          progress.classList.remove('active');
          bar.style.width = '0%';
        }, 500);
      };
    }

    // ========================================================================
    // DIAGNOSTICS TABS
    // ========================================================================
    function initDiagnosticsTabs() {
      const tabs = document.querySelectorAll('.diag-tab');
      tabs.forEach(tab => {
        tab.addEventListener('click', () => {
          const targetTab = tab.dataset.tab;

          // Update tab states
          tabs.forEach(t => {
            t.classList.remove('active');
            t.setAttribute('aria-selected', 'false');
          });
          tab.classList.add('active');
          tab.setAttribute('aria-selected', 'true');

          // Update panel states
          document.querySelectorAll('.diag-tab-panel').forEach(panel => {
            panel.classList.remove('active');
          });
          document.getElementById(targetTab + 'Tab').classList.add('active');
        });
      });
    }

    // ========================================================================
    // COLLAPSIBLE BOTTOM BAR
    // ========================================================================
    function toggleBottomBar() {
      const bar = document.getElementById('bottomBar');
      const icon = document.getElementById('collapseIcon');
      bar.classList.toggle('collapsed');
      icon.textContent = bar.classList.contains('collapsed') ? '▲' : '▼';
    }

    // ========================================================================
function updateSignalBars(quality) {
      const bars = document.getElementById('signalBars');
      if (bars) {
        bars.className = 'signal-bars';

        if (quality === 'quality-good') {
          bars.classList.add('excellent');
        } else if (quality === 'quality-fair') {
          bars.classList.add('fair');
        } else if (quality === 'quality-poor') {
          bars.classList.add('poor');
        }
      }
    }

    // ========================================================================
    // LATENCY GRAPH
    // ========================================================================
    function initLatencyGraph() {
      const graph = document.getElementById('latencyGraph');
      if (!graph) return;

      for (let i = 0; i < MAX_LATENCY_HISTORY; i++) {
        const bar = document.createElement('div');
        bar.className = 'latency-bar';
        bar.style.height = '5%';
        graph.appendChild(bar);
      }
    }

    function updateLatencyGraph(rttMs) {
      if (rttMs === null) return;

      latencyHistory.push(rttMs);
      if (latencyHistory.length > MAX_LATENCY_HISTORY) {
        latencyHistory.shift();
      }

      const graph = document.getElementById('latencyGraph');
      const bars = graph.querySelectorAll('.latency-bar');

      latencyHistory.forEach((rtt, index) => {
        if (bars[index]) {
          const height = Math.min((rtt / 500) * 100, 100);
          bars[index].style.height = height + '%';

          if (rtt > 300) {
            bars[index].classList.add('high');
            bars[index].classList.remove('medium');
          } else if (rtt > 150) {
            bars[index].classList.add('medium');
            bars[index].classList.remove('high');
          } else {
            bars[index].classList.remove('high', 'medium');
          }
        }
      });
    }

    // ========================================================================
    // CONNECTION TYPE DETECTION
    // ========================================================================
    

function startDiagnostics() {
      if (!diagnosticsEnabled) {
        return;
      }
      // Only show diagnostics panel if explicitly requested via URL parameter
      if (window.showDiagnosticsPanel) {
        const panel = document.getElementById('diagnosticsPanel');
        if (panel) {
          panel.classList.add('visible');
        }
        const fpsBadge = document.getElementById('fpsBadge');
        if (fpsBadge) {
          fpsBadge.classList.add('visible');
        }
      }
      updateCameraDiagnostics(null, null);
      startAudioLevelMonitor();
      initLatencyGraph();
    }

    function hideDiagnosticsPanel() {
      const panel = document.getElementById('diagnosticsPanel');
      if (panel) {
        panel.classList.remove('visible');
      }
      const fpsBadge = document.getElementById('fpsBadge');
      if (fpsBadge) {
        fpsBadge.classList.remove('visible');
      }
    }

    function updateCameraDiagnostics(videoOutboundReport, stats) {
      if (!diagnosticsEnabled) {
        return;
      }
      const resolutionEl = document.getElementById('cameraResolution');
      const frameRateEl = document.getElementById('cameraFrameRate');
      const codecEl = document.getElementById('cameraCodec');
      const bitrateEl = document.getElementById('cameraBitrate');

      if (!resolutionEl || !frameRateEl || !codecEl || !bitrateEl) {
        return;
      }

      let resolutionText = '--';
      let frameRateText = '--';
      let codecText = '--';
      let bitrateText = '--';

      const localTrack = localStream?.getVideoTracks()?.[0] || null;
      if (localTrack?.getSettings) {
        const settings = localTrack.getSettings();
        if (settings.width && settings.height) {
          resolutionText = `${settings.width}x${settings.height}`;
        }
        if (settings.frameRate) {
          frameRateText = `${Math.round(settings.frameRate)} fps`;
        }
      }

      if (videoOutboundReport) {
        if (stats && typeof videoOutboundReport.codecId === 'string') {
          const codecReport = stats.get(videoOutboundReport.codecId);
          if (codecReport && codecReport.mimeType) {
            codecText = codecReport.mimeType.replace('video/', '').toUpperCase();
          }
        }

        if (videoOutboundReport.bytesSent !== undefined) {
          const currentStats = {
            bytesSent: videoOutboundReport.bytesSent,
            framesEncoded: videoOutboundReport.framesEncoded ?? 0,
            timestamp: videoOutboundReport.timestamp
          };

          if (lastVideoRtpStats) {
            const bytesDelta = currentStats.bytesSent - lastVideoRtpStats.bytesSent;
            const framesDelta = currentStats.framesEncoded - lastVideoRtpStats.framesEncoded;
            const timeDeltaSeconds = (currentStats.timestamp - lastVideoRtpStats.timestamp) / 1000;
            if (timeDeltaSeconds > 0) {
              const bitrateKbps = (bytesDelta * 8) / timeDeltaSeconds / 1000;
              bitrateText = `${Math.max(0, bitrateKbps).toFixed(0)} kbps`;
              if (framesDelta >= 0) {
                frameRateText = `${Math.max(0, framesDelta / timeDeltaSeconds).toFixed(1)} fps`;
              }
            }
          }
          lastVideoRtpStats = currentStats;
        }

        if (resolutionText === '--') {
          const width = videoOutboundReport.frameWidth || videoOutboundReport.framesEncodedWidth;
          const height = videoOutboundReport.frameHeight || videoOutboundReport.framesEncodedHeight;
          if (width && height) {
            resolutionText = `${width}x${height}`;
          }
        }

        if (frameRateText === '--' && videoOutboundReport.framesPerSecond) {
          frameRateText = `${videoOutboundReport.framesPerSecond.toFixed(1)} fps`;
        }
      } else {
        lastVideoRtpStats = null;
      }

      resolutionEl.textContent = resolutionText;
      frameRateEl.textContent = frameRateText;
      codecEl.textContent = codecText;
      bitrateEl.textContent = bitrateText;
    }

    
