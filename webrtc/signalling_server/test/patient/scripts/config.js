    /**
     * PRODUCTION-READY WEBRTC WEBVIEW - ENHANCED UI/UX
     *
     * Compatible with:
     * - iOS WKWebView (PushKit/CallKit integration)
     * - Android WebView
     * - Browser-based testing (native-layer.html)
     *
     * CRITICAL: No timing issues, proper sequencing with native layer
     *
     * UI/UX ENHANCEMENTS:
     * - Clean, minimal interface optimized for telehealth calls
     * - Responsive design: Works on all screen sizes (320px - 1920px+)
     * - Smooth animations and transitions
     * - Toast notifications for user feedback
     * - Battery monitoring with warnings
     * - Network quality indicators with signal bars
     * - Countdown timer with alerts at 1min and 30sec
     * - Theme toggle (dark/light mode)
     * - Collapsible info panel to maximize video space
     * - Error modals with friendly messages and recovery options
     *
     * DIAGNOSTICS PANEL:
     * - Hidden by default for clean user experience
     * - Show via URL: ?diagnostics=debug or ?diagnostics=stats
     * - Toggle with keyboard: Ctrl+Shift+D (Cmd+Shift+D on Mac)
     * - Shows: RTT, packet loss, data usage, latency graph, FPS, video stats
     *
     * ALL ORIGINAL WEBRTC FUNCTIONALITY PRESERVED - ZERO CHANGES TO CORE LOGIC
     */

    // ========================================================================
    // CONFIGURATION
    // ========================================================================
    const DEFAULT_WS_PORT = 8081;
    const DEFAULT_SERVER_PORT = 8080;

    // Enhanced ICE servers with multiple STUN and TURN support
    const ICE_SERVERS = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      // TURN server for NAT traversal (UDP)
      {
        urls: 'turn:turn.revival365ai.com:3478',
        username: 'turnuser',
        credential: 'Revival@123'
      },
      // TURN server for NAT traversal (TCP fallback)
      {
        urls: 'turn:turn.revival365ai.com:3478?transport=tcp',
        username: 'turnuser',
        credential: 'Revival@123'
      }
    ];

    // ========================================================================
    // STATE
    // ========================================================================
    let ws = null;
    let wsMessageQueue = []; // Queue for messages when WebSocket is CONNECTING
    let iceCandidateQueue = []; // Queue for ICE candidates when WebSocket is not ready
    let pc = null;
    let localStream = null;
    let recoveringLocalMedia = false;
    let callId = null;
    let doctorId = null;
    let doctorName = null;
    let patientId = null;
    let authToken = null;
    let WS_URL = null;
    let callStartTime = null;
    let durationInterval = null;
    let countdownTotalSeconds = 5 * 60;
    let countdownRemaining = null;
    let countdownInterval = null;
    let callDeadlineEpoch = null;
    let diagnosticsEnabled = false;
    let performanceProfile = 'default';
    let remoteMediaStream = null;
    let remoteVideoReadySent = false;
    let remoteVideoReadyRetryTimer = null;
    let remotePlaceholder = null;
    let remotePlaceholderText = null;
    let previewModeActive = false;
    let remoteVideoStarted = false;
    let lastInboundVideoStats = { framesDecoded: null, framesReceived: null, timestamp: 0 };
    let inboundVideoReportStatus = 'unknown';
    let callFinalized = false;
    let offerSent = false;
    let waitingForDoctor = false;
    let networkMonitorInterval = null;
    let wsReconnectAttempts = 0;
    let wsReconnectTimer = null;
    let isAppActive = true;
    let initializationComplete = false;
    let callTimerStarted = false;
    let lastVideoRtpStats = null;
    let audioContext = null;
    let audioAnalyser = null;
    let audioDataArray = null;
    let audioMeterAnimation = null;
    let audioSourceNode = null;

    // New UI/UX state
    let latencyHistory = [];
    let totalBytesReceived = 0;
    let totalBytesSent = 0;
    let lastStatsTimestamp = null;
    let fpsCounter = 0;
    let lastFpsTime = Date.now();
    let batteryCheckInterval = null;
    let countdownWarningShown = { oneMinute: false, thirtySeconds: false };

    // ========================================================================
    // VIDEO PLAYBACK STATE (WebView Compatibility Fix)
    // ========================================================================
    let remotePlaybackUserActivated = false; // Track if remote video started playing (user gesture satisfied)
    let remotePlaybackEverSucceeded = false; // Track if remote video has ever played successfully

    const WS_MAX_RECONNECT_ATTEMPTS = 5;
    const WS_RECONNECT_BASE_INTERVAL = 2000; // ms
    const MAX_LATENCY_HISTORY = 20;

    // ========================================================================
    // NETWORK ADAPTATION STATE (WhatsApp-Style with Stability Fixes)
    // ========================================================================
    // WhatsApp Bitrate Strategy: Conservative with realistic thresholds
    let currentBitrateLimit = 300000; // Start at 300 kbps (WhatsApp default)
    let lastBitrateAdjustment = Date.now();
    let videoCurrentlyPaused = false; // Track if video is paused due to network
    let currentVideoQuality = 'good'; // Simplified: 'good', 'fair', 'audio-only'
    let lastBytesSent = null;
    let lastBytesTimestamp = null;
    let reconnectAttempts = 0;
    const MAX_RECONNECT_ATTEMPTS = 5;
    const BASE_RECONNECT_DELAY = 1000; // 1 second
    let iceFailedTimeout = null;
    let iceDisconnectedTimeout = null; // Timeout for ICE disconnected state
    let connectionDisconnectedTimeout = null; // Timeout for connection disconnected state (1s)
    let connectionDisconnectedErrorTimeout = null; // Timeout for connection disconnected error (30s)
    let connectionFailedTimeout = null; // Timeout for connection failed state (1s)
    let connectionFailedErrorTimeout = null; // Timeout for connection failed error (30s)
    let peerConnectionRecreationCount = 0;
    const MAX_PC_RECREATIONS = 3;
    let networkRecoveryStableTime = null; // Track when network became stable
    const RECOVERY_STABLE_DURATION = 20000; // 20 seconds (more conservative than before)

    // ========================================================================
    // NOTIFICATION DEBOUNCING (Prevent Spam)
    // ========================================================================
    let lastQualityNotification = null; // Track last notification time
    let lastNotifiedQuality = null; // Track last notified quality level
    let qualityStableTime = null; // When did quality last change
    const QUALITY_STABLE_DURATION = 5000; // 5 seconds - quality must stay changed before notifying
    const MIN_NOTIFICATION_INTERVAL = 15000; // 15 seconds - max 1 notification per 15s

    // WhatsApp-Style Bitrate Ladder (Simplified to 3 levels + realistic thresholds)
    const WHATSAPP_BITRATES = {
      good: 300000,        // 200-400 kbps: Good quality for most networks
      fair: 150000         // 100-200 kbps: Acceptable quality on poor networks
      // audio-only: 0 kbps (handled separately)
    };

    // ========================================================================
    // FREEZE FRAME STATE (WhatsApp-Style)
    // ========================================================================
    let lastGoodFrame = null;
    let freezeFrameInterval = null;
    let isVideoFrozen = false;
    let remoteVideoTrack = null;
    let hasEverConnected = false; // Track if this is initial connection or reconnection

    // ========================================================================
    // MEDIA CONTROLS (Camera & Microphone Toggle)
    // ========================================================================
    let isMicMuted = false;  // AUDIO FIX: Explicitly initialized to false (unmuted)
    let isCameraOff = false;
    let isSpeakerOn = true;
    let deferredLocalAutoplayTrigger = null;
    let deferredRemoteAutoplayTrigger = null;

    
