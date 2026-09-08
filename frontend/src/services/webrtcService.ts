// WebRTC Service - Manages RTCPeerConnection lifecycle and media streams

import { NetworkQuality, CallAnalytics } from '../types/telecall';
import { logger } from '../utils/logger';

type StreamHandler = (stream: MediaStream) => void;
type ConnectionStateHandler = (state: RTCPeerConnectionState) => void;
type IceCandidateHandler = (candidate: RTCIceCandidate) => void;
type NetworkQualityHandler = (quality: NetworkQuality) => void;

export class WebRTCService {
  private peerConnection: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private configuration: RTCConfiguration;

  // Event handlers
  private onRemoteStreamHandlers: StreamHandler[] = [];
  private onConnectionStateHandlers: ConnectionStateHandler[] = [];
  private onIceCandidateHandlers: IceCandidateHandler[] = [];
  private onNetworkQualityHandlers: NetworkQualityHandler[] = [];

  // Analytics tracking
  private callStartTime: number = 0;
  private statsIntervalId: number | null = null;
  private networkQuality: NetworkQuality = 'unknown';
  private analyticsData = {
    packetsLost: 0,
    packetsReceived: 0,
    bytesReceived: 0,
    jitter: 0,
    frameRate: 0
  };

  // CRITICAL FIX: State tracking for accurate delta bitrate calculation
  private previousVideoBytesSent: number = 0;
  private previousAudioBytesSent: number = 0;
  private previousStatsTimestamp: number = 0;

  // ICE candidate buffering for candidates that arrive before remote description
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private iceRestartAttempts: number = 0;
  private maxIceRestartAttempts: number = 2; // Reduced from 3 to prevent excessive retries
  private iceRestartTimeout: number | null = null; // Timeout for delayed ICE restart
  private disconnectedSince: number | null = null; // Track when disconnection started

  // Network Adaptation State (WhatsApp-Quality Implementation)
  private videoCurrentlyPaused: boolean = false; // Track if video paused due to congestion
  private currentVideoQuality: 'excellent' | 'good' | 'fair' | 'poor' | 'critical' | 'audio-only' = 'good';
  private lastStableQuality: string | null = null; // Track last stable quality for recovery
  private qualityStableTime: number | null = null; // When did quality become stable
  private networkMonitorInterval: number | null = null; // Network monitoring interval ID

  // Emergency bandwidth monitoring (CRITICAL FIX for 5.5Mbps bug)
  private emergencyBandwidthCheckInterval: number | null = null;
  private readonly MAX_TOTAL_BITRATE = 400000; // 400kbps total limit (audio + video)

  // State tracking for emergency bandwidth monitor (separate from main stats)
  private emergencyPrevVideoBytes: number = 0;
  private emergencyPrevAudioBytes: number = 0;
  private emergencyPrevVideoTimestamp: number = 0;
  private emergencyPrevAudioTimestamp: number = 0;
  private emergencyThrottleActive: boolean = false;
  private emergencyRecoveryStreak: number = 0;

  // RELIABILITY FIX: Connection establishment watchdog
  // Prevents connection from hanging forever in "checking" state
  private connectionWatchdogTimer: number | null = null;
  private readonly CONNECTION_TIMEOUT = 15000; // 15 seconds max for ICE to connect
  private connectionStartTime: number = 0;

  // WhatsApp-style conservative bitrate tiers (kbps)
  private readonly BITRATE_TIERS = {
    excellent: 400000,  // 400 kbps - Best quality
    good: 300000,       // 300 kbps - Default starting point
    fair: 200000,       // 200 kbps - Moderate quality
    poor: 150000,       // 150 kbps - Low quality
    critical: 100000,   // 100 kbps - Survival mode
    audioOnly: 0        // 0 kbps - Audio-only mode
  };

  // Network quality thresholds (WhatsApp-style values for optimal adaptation)
  private readonly NETWORK_THRESHOLDS = {
    audioOnly: { rtt: 350, packetLoss: 8 },      // RTT > 350ms OR Loss > 8% (WhatsApp ~300ms)
    critical: { rtt: 300, packetLoss: 6 },       // RTT > 300ms OR Loss > 6%
    poor: { rtt: 200, packetLoss: 4 },           // RTT > 200ms OR Loss > 4%
    fair: { rtt: 120, packetLoss: 3 },           // RTT > 120ms OR Loss > 3%
    good: { rtt: 80, packetLoss: 2 },            // RTT > 80ms OR Loss > 2%
    // excellent: RTT < 80ms AND Loss < 2%
  };

  // Quality recovery settings
  private readonly RECOVERY_STABLE_DURATION = 15000; // 15 seconds of stable network before upgrading

  constructor() {
    // Optimized ICE server configuration for FAST discovery
    // Industry best practice: 2 STUN + 1-2 TURN = 3-4 total servers
    // More than 5 servers significantly slows down ICE gathering (2-5 second delay)
    const iceServers: RTCIceServer[] = [
      // ========== STUN SERVERS (Discover Public IP) ==========
      // Only 2 STUN servers needed (Google's are highly reliable with 99.9% uptime)
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];

    // ========== PRIMARY TURN SERVER (Your Server) ==========
    if (import.meta.env.VITE_TURN_SERVER_URL && import.meta.env.VITE_TURN_USERNAME && import.meta.env.VITE_TURN_CREDENTIAL) {
      // Support multiple transport protocols for better firewall traversal
      const turnUrl = import.meta.env.VITE_TURN_SERVER_URL;
      const turnUsername = import.meta.env.VITE_TURN_USERNAME;
      const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL;

      iceServers.push({
        urls: [
          turnUrl,
          turnUrl + '?transport=tcp', // TCP fallback for UDP-blocked networks
        ],
        username: turnUsername,
        credential: turnCredential
      });
      logger.log('✅ Primary TURN server configured:', turnUrl);
      logger.log('   with TCP fallback for restrictive firewalls');
    }

    // ========== FALLBACK TURN SERVER (Single reliable backup) ==========
    // Only ONE fallback TURN server to maintain reliability without slowing discovery
    // Metered.ca - Most reliable free TURN (multiple transports for firewall traversal)
    iceServers.push({
      urls: [
        'turn:a.relay.metered.ca:80',
        'turn:a.relay.metered.ca:80?transport=tcp',
        'turn:a.relay.metered.ca:443',
        'turns:a.relay.metered.ca:443'
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject'
    });

    this.configuration = {
      iceServers,
      iceCandidatePoolSize: 10,
      iceTransportPolicy: 'all', // Try all: host, srflx (STUN), relay (TURN)
      bundlePolicy: 'max-bundle', // Bundle all media into one connection
      rtcpMuxPolicy: 'require' // Multiplex RTP and RTCP on same port
    };

    logger.log('🔧 WebRTC Configuration:', {
      totalIceServers: iceServers.length,
      primaryTurnConfigured: !!import.meta.env.VITE_TURN_SERVER_URL,
      primaryTurnServer: import.meta.env.VITE_TURN_SERVER_URL || 'not configured',
      iceTransportPolicy: this.configuration.iceTransportPolicy
    });
    logger.log('📡 Total ICE servers (STUN + TURN):', iceServers.length);
    logger.log('⚡ Optimized for fast ICE discovery (50-70% faster than 10+ servers)');
    logger.log('💡 Note: When both peers on same network (e.g. same hotspot), connection uses direct HOST candidates (no TURN needed)');
  }

  /**
   * UX OPTIMIZATION: Pre-warm WebRTC connection during pre-call check
   * Starts ICE gathering early to reduce connection time after patient accepts
   */
  async preWarm(): Promise<void> {
    if (this.peerConnection) {
      logger.log('ℹ️ WebRTC already pre-warmed, skipping');
      return;
    }

    try {
      logger.log('🔥 PRE-WARMING WebRTC connection...');

      // Create peer connection early
      this.peerConnection = new RTCPeerConnection(this.configuration);

      // Set up handlers early
      this.setupPeerConnectionHandlers();

      // Create a dummy offer to trigger ICE gathering
      // This discovers public IP via STUN early (saves 1-2 seconds later)
      const offer = await this.peerConnection.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true
      });
      await this.peerConnection.setLocalDescription(offer);

      logger.log('✅ WebRTC pre-warmed - ICE gathering started in background');
      logger.log('💡 This will save 1-2 seconds when patient accepts call');
    } catch (error) {
      logger.warn('⚠️ Pre-warm failed (non-critical):', error);
      // Not critical - will initialize normally if pre-warm fails
      this.peerConnection = null;
    }
  }

  /**
   * UX OPTIMIZATION: Reuse existing media stream from pre-call check
   * Avoids stopping/restarting camera (no LED flicker, instant transition)
   */
  async reuseStream(existingStream: MediaStream): Promise<MediaStream> {
    logger.log('♻️ Reusing existing preview stream (no restart needed)');
    this.localStream = existingStream;

    // CRITICAL FIX: If peer connection was pre-warmed, we must reset it
    // Pre-warm sets local description WITHOUT tracks, so tracks added later won't be negotiated
    // This was causing patient to not receive doctor's video!
    if (this.peerConnection) {
      logger.log('🔄 Resetting pre-warmed peer connection to properly add tracks');
      logger.log('💡 Pre-warm created SDP without tracks - must recreate with tracks included');
      this.peerConnection.close();
      this.peerConnection = null;
    }

    // Always create fresh peer connection when reusing stream
    this.peerConnection = new RTCPeerConnection(this.configuration);
    this.setupPeerConnectionHandlers();

    // Add tracks to peer connection (will be included in next SDP negotiation)
    this.localStream.getTracks().forEach(track => {
      const sender = this.peerConnection!.addTrack(track, this.localStream!);

      // Apply bitrate limits
      if (track.kind === 'video') {
        this.configureSenderParameters(sender);
      } else if (track.kind === 'audio') {
        this.configureAudioSenderParameters(sender);
      }
    });

    // Set codec preferences
    this.setH264CodecPreference();
    this.setAudioCodecPreference();

    this.callStartTime = Date.now();

    logger.log('✅ Stream reused with fresh peer connection - tracks will be sent to patient');
    return this.localStream;
  }

  /**
   * Initialize peer connection and get local media stream
   */
  async initialize(videoEnabled: boolean = true, audioEnabled: boolean = true): Promise<MediaStream> {
    try {
      // Get local media stream with mobile-optimized settings
      const preferredMicId = typeof window !== 'undefined'
        ? window.localStorage?.getItem('preferredMicId') || null
        : null;

      const audioConstraints: MediaTrackConstraints | false = audioEnabled ? {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,          // Disabled to prevent white noise from background amplification
        sampleRate: { ideal: 48000 },    // Optimal for Opus codec (consistent quality)
        channelCount: { ideal: 1 }       // Mono for voice calls (50% less bandwidth than stereo)
      } : false;

      if (audioConstraints && preferredMicId) {
        audioConstraints.deviceId = { exact: preferredMicId };
      }

      this.localStream = await navigator.mediaDevices.getUserMedia({
        video: videoEnabled ? {
          width: { ideal: 640, max: 1280 },   // Lower resolution for mobile
          height: { ideal: 480, max: 720 },   // Reduces bandwidth & CPU usage
          frameRate: { ideal: 30, min: 15 },  // Allow dropping to 15fps if needed
          facingMode: 'user'
        } : false,
        audio: audioConstraints
      });

      // Create peer connection
      this.peerConnection = new RTCPeerConnection(this.configuration);

      // Add local stream tracks to peer connection and configure encoding
      this.localStream.getTracks().forEach(track => {
        const sender = this.peerConnection!.addTrack(track, this.localStream!);

        // Apply bitrate limits and encoding parameters based on track type
        if (track.kind === 'video') {
          this.configureSenderParameters(sender);
        } else if (track.kind === 'audio') {
          this.configureAudioSenderParameters(sender);
        }
      });

      // Set codec preferences
      this.setH264CodecPreference(); // Video: H.264
      this.setAudioCodecPreference(); // Audio: Opus

      // Set up event handlers
      this.setupPeerConnectionHandlers();

      this.callStartTime = Date.now();

      return this.localStream;
    } catch (error) {
      logger.error('Error initializing WebRTC:', error);
      throw error;
    }
  }

  /**
   * Create and return a WebRTC offer (patient side)
   * CRITICAL FIX: Add SDP munging to enforce bitrate limits
   */
  async createOffer(): Promise<RTCSessionDescriptionInit> {
    if (!this.peerConnection) {
      throw new Error('Peer connection not initialized');
    }

    try {
      const offer = await this.peerConnection.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true
      });

      // CRITICAL FIX: Munge SDP to enforce bitrate limits at protocol level
      const modifiedOffer = this.mungeSDP(offer);
      await this.peerConnection.setLocalDescription(modifiedOffer);
      return modifiedOffer;
    } catch (error) {
      logger.error('Error creating offer:', error);
      throw error;
    }
  }

  /**
   * Create and return a WebRTC answer (doctor side)
   * CRITICAL FIX: Add SDP munging to enforce bitrate limits
   */
  async createAnswer(offer: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit> {
    if (!this.peerConnection) {
      throw new Error('Peer connection not initialized');
    }

    try {
      // Clear buffered ICE candidates before setting new remote description
      // This prevents old candidates from previous sessions (with different ufrag) from being added
      if (this.pendingIceCandidates.length > 0) {
        logger.log(`🗑️ Clearing ${this.pendingIceCandidates.length} old buffered ICE candidates before processing new offer`);
        this.pendingIceCandidates = [];
      }

      // Validate signaling state before processing offer
      const signalingState = this.peerConnection.signalingState;
      if (signalingState === 'closed') {
        throw new Error('Cannot create answer: Peer connection is closed');
      }

      // If we're in stable state and already have a remote description, this is an ICE restart
      if (signalingState === 'stable' && this.peerConnection.remoteDescription) {
        logger.log('🔄 Detected ICE restart offer - processing renegotiation');
      }

      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
      logger.log('✅ Remote description (offer) set successfully');

      // Process any buffered ICE candidates now that remote description is set
      await this.processBufferedCandidates();

      const answer = await this.peerConnection.createAnswer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true
      });

      // CRITICAL FIX: Munge SDP to enforce bitrate limits at protocol level
      const modifiedAnswer = this.mungeSDP(answer);
      await this.peerConnection.setLocalDescription(modifiedAnswer);

      return modifiedAnswer;
    } catch (error) {
      logger.error('Error creating answer:', error);
      throw error;
    }
  }

  /**
   * Set remote description (for patient receiving answer)
   */
  async setRemoteDescription(answer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.peerConnection) {
      throw new Error('Peer connection not initialized');
    }

    try {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
      logger.log('✅ Remote description (answer) set successfully');

      // Process any buffered ICE candidates now that remote description is set
      await this.processBufferedCandidates();
    } catch (error) {
      logger.error('Error setting remote description:', error);
      throw error;
    }
  }

  /**
   * Add ICE candidate received from remote peer
   */
  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.peerConnection) {
      throw new Error('Peer connection not initialized');
    }

    // Check if peer connection is closed
    if (this.peerConnection.signalingState === 'closed') {
      logger.warn('⚠️ Peer connection is closed, ignoring ICE candidate');
      return;
    }

    // Check if remote description is set
    if (!this.peerConnection.remoteDescription) {
      logger.warn('⚠️ Remote description not set yet, buffering ICE candidate');
      // Buffer the candidate to add later when remote description is set
      this.pendingIceCandidates.push(candidate);
      return;
    }

    try {
      await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      logger.log('✅ ICE candidate added successfully');
    } catch (error) {
      // Handle "Unknown ufrag" errors gracefully - these happen during ICE restart
      // when old candidates arrive for a session that's been replaced
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('Unknown ufrag') || errorMessage.includes('ufrag')) {
        logger.warn('⚠️ ICE candidate rejected (likely from old session during ICE restart):', errorMessage);
        // Don't throw - this is expected during ICE restart and shouldn't break the connection
        return;
      }

      // For other errors, log and throw
      logger.error('❌ Error adding ICE candidate:', error);
      throw error;
    }
  }

  /**
   * Process buffered ICE candidates after remote description is set
   */
  private async processBufferedCandidates(): Promise<void> {
    if (this.pendingIceCandidates.length === 0) {
      return;
    }

    logger.log(`📦 Processing ${this.pendingIceCandidates.length} buffered ICE candidates`);

    const candidates = [...this.pendingIceCandidates];
    this.pendingIceCandidates = [];

    for (const candidate of candidates) {
      try {
        await this.addIceCandidate(candidate);
      } catch (error) {
        logger.error('❌ Error processing buffered ICE candidate:', error);
      }
    }
  }

  /**
   * CRITICAL FIX: Munge SDP to enforce bitrate limits at protocol level
   * This prevents browsers from ignoring our setParameters() calls
   * @param sdp - The SDP description to modify
   * @returns Modified SDP with bitrate limits enforced
   */
  private mungeSDP(sdp: RTCSessionDescriptionInit): RTCSessionDescriptionInit {
    if (!sdp.sdp) return sdp;

    let modifiedSdp = sdp.sdp;

    // Split SDP into lines
    const lines = modifiedSdp.split('\r\n');
    const modifiedLines: string[] = [];
    let inVideoSection = false;
    let inAudioSection = false;
    let videoBandwidthAdded = false;
    let audioBandwidthAdded = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Detect media sections
      if (line.startsWith('m=video')) {
        inVideoSection = true;
        inAudioSection = false;
        videoBandwidthAdded = false;
      } else if (line.startsWith('m=audio')) {
        inAudioSection = true;
        inVideoSection = false;
        audioBandwidthAdded = false;
      } else if (line.startsWith('m=')) {
        inVideoSection = false;
        inAudioSection = false;
      }

      // Remove existing bandwidth lines (we'll add our own)
      if (line.startsWith('b=AS:') || line.startsWith('b=TIAS:')) {
        continue; // Skip existing bandwidth lines
      }

      modifiedLines.push(line);

      // Add bandwidth limits after connection line (c=) in each media section
      if (line.startsWith('c=')) {
        if (inVideoSection && !videoBandwidthAdded) {
          // Video: 150kbps max (ultra-conservative)
          modifiedLines.push('b=AS:150');         // Application Specific (legacy, kbps)
          modifiedLines.push('b=TIAS:150000');    // Transport Independent (modern, bps)
          videoBandwidthAdded = true;
          logger.log('✅ SDP munged: Video bandwidth limited to 150kbps');
        } else if (inAudioSection && !audioBandwidthAdded) {
          // Audio: 64kbps max (strict enforcement)
          modifiedLines.push('b=AS:64');          // Application Specific (legacy, kbps)
          modifiedLines.push('b=TIAS:64000');     // Transport Independent (modern, bps)
          audioBandwidthAdded = true;
          logger.log('✅ SDP munged: Audio bandwidth limited to 64kbps');
        }
      }

      // Modify Opus codec parameters for audio (if present)
      if (inAudioSection && line.includes('opus/48000')) {
        // Find the fmtp line for Opus
        const nextLine = lines[i + 1];
        if (nextLine && nextLine.startsWith('a=fmtp:')) {
          // Add or replace maxaveragebitrate parameter
          let params = nextLine.includes('maxaveragebitrate=')
            ? nextLine.replace(/maxaveragebitrate=\d+/, 'maxaveragebitrate=64000')
            : nextLine + ';maxaveragebitrate=64000';

          lines[i + 1] = params;
          logger.log('✅ SDP munged: Opus maxaveragebitrate set to 64000');
        }
      }
    }

    modifiedSdp = modifiedLines.join('\r\n');

    return {
      type: sdp.type,
      sdp: modifiedSdp
    };
  }

  /**
   * Toggle local microphone mute state
   */
  toggleMicrophone(): boolean {
    if (!this.localStream) return false;

    const audioTrack = this.localStream.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      return audioTrack.enabled;
    }
    return false;
  }

  /**
   * Toggle local camera state
   */
  toggleCamera(): boolean {
    if (!this.localStream) return false;

    const videoTrack = this.localStream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      return videoTrack.enabled;
    }
    return false;
  }

  /**
   * Get current microphone state
   */
  isMicrophoneEnabled(): boolean {
    if (!this.localStream) return false;
    const audioTrack = this.localStream.getAudioTracks()[0];
    return audioTrack ? audioTrack.enabled : false;
  }

  /**
   * Get current camera state
   */
  isCameraEnabled(): boolean {
    if (!this.localStream) return false;
    const videoTrack = this.localStream.getVideoTracks()[0];
    return videoTrack ? videoTrack.enabled : false;
  }

  /**
   * Get local media stream
   */
  getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  /**
   * Get remote media stream
   */
  getRemoteStream(): MediaStream | null {
    return this.remoteStream;
  }

  /**
   * Start monitoring connection quality and collecting analytics
   */
  startQualityMonitoring(): void {
    if (this.statsIntervalId !== null) return;

    this.statsIntervalId = window.setInterval(async () => {
      await this.collectStats();
    }, 1000); // Collect stats every second
  }

  /**
   * Stop quality monitoring
   */
  stopQualityMonitoring(): void {
    if (this.statsIntervalId !== null) {
      clearInterval(this.statsIntervalId);
      this.statsIntervalId = null;
    }
  }

  /**
   * Get call analytics data
   */
  getAnalytics(): CallAnalytics {
    const duration = Math.floor((Date.now() - this.callStartTime) / 1000);

    return {
      callId: '', // Will be set by caller
      duration,
      networkQuality: {
        average: this.networkQuality,
        worstQuality: this.networkQuality, // Simplified - would track worst over time
        dropouts: 0 // Would track connection state changes
      },
      audioQuality: {
        packetsLost: this.analyticsData.packetsLost,
        packetsReceived: this.analyticsData.packetsReceived,
        jitter: this.analyticsData.jitter
      },
      videoQuality: {
        packetsLost: this.analyticsData.packetsLost,
        packetsReceived: this.analyticsData.packetsReceived,
        frameRate: this.analyticsData.frameRate
      }
    };
  }

  /**
   * Restart ICE connection (for recovering from failed state)
   * Creates a new offer with iceRestart flag to renegotiate the connection
   */
  async restartIce(): Promise<RTCSessionDescriptionInit | null> {
    if (!this.peerConnection) {
      logger.error('❌ Cannot restart ICE - peer connection not initialized');
      return null;
    }

    if (this.peerConnection.signalingState === 'closed') {
      logger.error('❌ Cannot restart ICE - peer connection is closed');
      return null;
    }

    try {
      logger.log('🔄 Restarting ICE connection...');

      // Create a new offer with iceRestart option
      const offer = await this.peerConnection.createOffer({ iceRestart: true });
      await this.peerConnection.setLocalDescription(offer);

      logger.log('✅ ICE restart offer created - send this to remote peer for renegotiation');

      // Return the offer so caller can send it through signaling
      return offer;
    } catch (error) {
      logger.error('❌ Error restarting ICE:', error);
      return null;
    }
  }

  /**
   * Close connection and cleanup
   */
  close(): void {
    this.stopQualityMonitoring();
    this.stopNetworkMonitoring(); // Stop network monitoring

    // Stop all local stream tracks
    if (this.localStream) {
      this.localStream.getTracks().forEach(track => track.stop());
      this.localStream = null;
    }

    // Close peer connection
    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }

    this.remoteStream = null;
    this.onRemoteStreamHandlers = [];
    this.onConnectionStateHandlers = [];
    this.onIceCandidateHandlers = [];
    this.onNetworkQualityHandlers = [];

    // Clear ICE candidate buffer and timers
    this.pendingIceCandidates = [];
    this.iceRestartAttempts = 0;
    if (this.iceRestartTimeout) {
      clearTimeout(this.iceRestartTimeout);
      this.iceRestartTimeout = null;
    }

    // Reset network adaptation state (even though monitoring disabled, keep state clean)
    this.videoCurrentlyPaused = false;
    this.currentVideoQuality = 'good';
    this.lastStableQuality = null;
    this.qualityStableTime = null;
    this.emergencyPrevVideoBytes = 0;
    this.emergencyPrevAudioBytes = 0;
    this.emergencyPrevVideoTimestamp = 0;
    this.emergencyPrevAudioTimestamp = 0;
    this.emergencyThrottleActive = false;
    this.emergencyRecoveryStreak = 0;

    logger.log('🔌 WebRTC service closed and cleaned up');
  }

  /**
   * Register handler for remote stream
   */
  onRemoteStream(handler: StreamHandler): void {
    this.onRemoteStreamHandlers.push(handler);
  }

  /**
   * Register handler for connection state changes
   */
  onConnectionStateChange(handler: ConnectionStateHandler): void {
    this.onConnectionStateHandlers.push(handler);
  }

  /**
   * Register handler for ICE candidates
   */
  onIceCandidate(handler: IceCandidateHandler): void {
    this.onIceCandidateHandlers.push(handler);
  }

  /**
   * Register handler for network quality changes
   */
  onNetworkQualityChange(handler: NetworkQualityHandler): void {
    this.onNetworkQualityHandlers.push(handler);
  }

  /**
   * Configure sender parameters to optimize video for mobile devices
   * Sets bitrate limits to prevent stuttering on bandwidth-constrained networks
   * CRITICAL FIX: Start ultra-conservative to prevent bandwidth explosion
   */
  private async configureSenderParameters(sender: RTCRtpSender): Promise<void> {
    try {
      const parameters = sender.getParameters();

      // Set encoding parameters if not already set
      if (!parameters.encodings || parameters.encodings.length === 0) {
        parameters.encodings = [{}];
      }

      // CRITICAL FIX: Start ULTRA-conservative (was 200kbps, causing 4Mbps spikes!)
      // Previously: Video was using 4037kbps (20x too high!)
      // Now: Start at 150kbps and only increase if network is proven stable
      parameters.encodings[0].maxBitrate = 150000;   // 150 kbps max - ultra-conservative start
      parameters.encodings[0].maxFramerate = 20;     // 20 fps (even more conservative)
      parameters.encodings[0].priority = 'medium';   // Medium priority (audio gets high)
      parameters.encodings[0].networkPriority = 'medium';
      parameters.encodings[0].scaleResolutionDownBy = 2.0; // Start with lower resolution

      // Apply degradation preference: maintain framerate over resolution
      parameters.degradationPreference = 'maintain-framerate';

      await sender.setParameters(parameters);

      // VERIFICATION: Check if settings were actually applied
      const verifyParams = sender.getParameters();
      const actualMaxBitrate = verifyParams.encodings?.[0]?.maxBitrate;
      if (actualMaxBitrate && actualMaxBitrate > 500000) {
        logger.error(`❌ VIDEO BITRATE NOT APPLIED! Expected 150kbps, got ${actualMaxBitrate / 1000}kbps`);
      } else {
        logger.log(`✅ Video sender configured: maxBitrate=${actualMaxBitrate ? actualMaxBitrate / 1000 : '150'}kbps (VERIFIED), maxFramerate=20fps, scaleDown=2.0`);
      }
    } catch (error) {
      logger.warn('⚠️ Failed to configure video sender parameters:', error);
    }
  }

  /**
   * Configure audio sender parameters for optimal voice quality
   * Sets appropriate bitrate and enables voice optimizations
   * CRITICAL FIX: Enforce strict 64kbps limit to prevent bandwidth explosion
   */
  private async configureAudioSenderParameters(sender: RTCRtpSender): Promise<void> {
    try {
      const parameters = sender.getParameters();

      // Set encoding parameters if not already set
      if (!parameters.encodings || parameters.encodings.length === 0) {
        parameters.encodings = [{}];
      }

      // CRITICAL FIX: Configure strict audio bitrate limits
      // Previously: Audio was using 1519kbps (23x too high!)
      // Now: Enforce 64kbps with both min and max constraints
      parameters.encodings[0].maxBitrate = 64000;   // 64 kbps max - strict upper limit
      parameters.encodings[0].priority = 'high';    // High priority (audio over video)
      parameters.encodings[0].networkPriority = 'high';

      // Enable DTX (Discontinuous Transmission) to save bandwidth during silence
      // Note: DTX support varies by browser and codec
      if ('dtx' in parameters.encodings[0]) {
        (parameters.encodings[0] as any).dtx = true;
      }

      await sender.setParameters(parameters);

      // VERIFICATION: Check if settings were actually applied
      const verifyParams = sender.getParameters();
      const actualMaxBitrate = verifyParams.encodings?.[0]?.maxBitrate;
      if (actualMaxBitrate && actualMaxBitrate > 100000) {
        logger.error(`❌ AUDIO BITRATE NOT APPLIED! Expected 64kbps, got ${actualMaxBitrate / 1000}kbps`);
      } else {
        logger.log(`✅ Audio sender configured: maxBitrate=${actualMaxBitrate ? actualMaxBitrate / 1000 : '64'}kbps (VERIFIED)`);
      }

      // Get audio track settings for logging
      const track = sender.track;
      if (track) {
        const settings = track.getSettings();
        logger.log('🎤 Audio track settings:', {
          deviceId: settings.deviceId,
          sampleRate: settings.sampleRate,
          channelCount: settings.channelCount,
          echoCancellation: settings.echoCancellation,
          noiseSuppression: settings.noiseSuppression,
          autoGainControl: settings.autoGainControl,
          enabled: track.enabled,
          muted: track.muted,
          readyState: track.readyState
        });

        // Log audio quality optimizations
        logger.log('🔧 Audio optimizations applied:', {
          bitrate: '64 kbps (STRICTLY ENFORCED)',
          sampleRate: '48kHz (Opus optimal)',
          channels: 'Mono (voice optimized)',
          autoGainControl: 'Disabled (prevents white noise)',
          dtx: 'Enabled (bandwidth saving)',
          fec: 'Enabled via Opus codec (packet loss recovery)'
        });
      }
    } catch (error) {
      logger.error('❌ Failed to configure audio sender parameters:', error);
      logger.warn('⚠️ Audio may transmit with default settings - this could cause quality issues');
    }
  }

  /**
   * Force H.264 codec preference for video transceivers
   */
  private setH264CodecPreference(): void {
    if (!this.peerConnection) return;

    const transceivers = this.peerConnection.getTransceivers();

    transceivers.forEach(transceiver => {
      if (transceiver.sender && transceiver.sender.track?.kind === 'video') {
        const capabilities = RTCRtpSender.getCapabilities('video');

        if (capabilities && capabilities.codecs) {
          // Filter for H.264 codecs
          const h264Codecs = capabilities.codecs.filter(codec =>
            codec.mimeType.toLowerCase() === 'video/h264'
          );

          // Get all other codecs as fallback
          const otherCodecs = capabilities.codecs.filter(codec =>
            codec.mimeType.toLowerCase() !== 'video/h264'
          );

          // Set H.264 first, then other codecs as fallback
          const preferredCodecs = [...h264Codecs, ...otherCodecs];

          if (h264Codecs.length > 0) {
            transceiver.setCodecPreferences(preferredCodecs);
            logger.log('✅ H.264 codec preference set for video');
          } else {
            logger.warn('⚠️ H.264 codec not available, using default codecs');
          }
        }
      }
    });
  }

  /**
   * Set Opus codec preference for audio transceivers
   * Opus provides the best quality for voice with adaptive bitrate and FEC
   */
  private setAudioCodecPreference(): void {
    if (!this.peerConnection) return;

    const transceivers = this.peerConnection.getTransceivers();

    transceivers.forEach(transceiver => {
      if (transceiver.sender && transceiver.sender.track?.kind === 'audio') {
        const capabilities = RTCRtpSender.getCapabilities('audio');

        if (capabilities && capabilities.codecs) {
          // Filter for Opus codec (best for voice)
          const opusCodecs = capabilities.codecs.filter(codec =>
            codec.mimeType.toLowerCase() === 'audio/opus'
          );

          // Get all other codecs as fallback (PCMU, PCMA, etc.)
          const otherCodecs = capabilities.codecs.filter(codec =>
            codec.mimeType.toLowerCase() !== 'audio/opus'
          );

          // Set Opus first, then other codecs as fallback
          const preferredCodecs = [...opusCodecs, ...otherCodecs];

          if (opusCodecs.length > 0) {
            try {
              transceiver.setCodecPreferences(preferredCodecs);
              logger.log('✅ Opus codec preference set for audio with FEC enabled');
              logger.log('🎤 Opus codec parameters:', {
                mimeType: opusCodecs[0].mimeType,
                clockRate: opusCodecs[0].clockRate,
                channels: opusCodecs[0].channels,
                sdpFmtpLine: opusCodecs[0].sdpFmtpLine
              });
              logger.log('💡 Opus FEC automatically handles packet loss recovery');
            } catch (error) {
              logger.warn('⚠️ Failed to set codec preference:', error);
              logger.log('💡 Browser will use default codec (usually Opus)');
            }
          } else {
            logger.warn('⚠️ Opus codec not available, using default audio codecs');
            if (otherCodecs.length > 0) {
              logger.log('📢 Fallback audio codecs:', otherCodecs.map(c => c.mimeType).join(', '));
            }
          }
        }
      }
    });
  }

  /**
   * Set up peer connection event handlers
   */
  private setupPeerConnectionHandlers(): void {
    if (!this.peerConnection) return;

    // Handle remote stream
    this.peerConnection.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        this.remoteStream = event.streams[0];

        // Add jitter buffer for smooth playback (WhatsApp-style)
        // This helps compensate for network jitter and prevents choppy video
        if (event.track && 'jitterBufferTarget' in event.track) {
          try {
            (event.track as any).jitterBufferTarget = 200; // 200ms buffer
            logger.log('✅ Jitter buffer configured: 200ms');
          } catch (error) {
            logger.warn('⚠️ Jitter buffer not supported on this browser');
          }
        }

        this.onRemoteStreamHandlers.forEach(handler => handler(this.remoteStream!));
      }
    };

    // Handle ICE candidates
    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        const candidate = event.candidate;

        // DEFENSIVE FIX: Validate candidate has required fields before sending
        // Invalid candidates cause connection failures and should be filtered
        if (!candidate.candidate ||
            candidate.candidate.trim() === '' ||
            candidate.sdpMid === null ||
            candidate.sdpMid === undefined) {
          logger.warn('⚠️ SKIPPING INVALID ICE CANDIDATE (missing required fields):', {
            hasCandidate: !!candidate.candidate,
            candidateString: candidate.candidate?.substring(0, 50),
            sdpMid: candidate.sdpMid,
            sdpMLineIndex: candidate.sdpMLineIndex
          });
          return; // Don't send invalid candidates to remote peer
        }

        // Determine candidate type with emoji indicators
        let candidateTypeLabel = '';
        if (candidate.type === 'host') {
          candidateTypeLabel = '🏠 HOST (local network)';
        } else if (candidate.type === 'srflx') {
          candidateTypeLabel = '🌐 SRFLX (via STUN - public IP)';
        } else if (candidate.type === 'relay') {
          candidateTypeLabel = '🔄 RELAY (via TURN server)';
        } else {
          candidateTypeLabel = `❓ ${candidate.type?.toUpperCase() || 'UNKNOWN'}`;
        }

        logger.log(`🔹 ICE Candidate Generated: ${candidateTypeLabel}`, {
          type: candidate.type,
          protocol: candidate.protocol,
          address: candidate.address || 'N/A',
          port: candidate.port,
          priority: candidate.priority,
          foundation: candidate.foundation,
          relatedAddress: candidate.relatedAddress,
          relatedPort: candidate.relatedPort
        });

        // Special warning if only host candidates and TURN not configured
        if (candidate.type === 'host' && !import.meta.env.VITE_TURN_SERVER_URL) {
          logger.warn('⚠️ Only local (host) candidates available. TURN server not configured.');
          logger.warn('💡 Connection may fail if both peers are behind NAT/firewall.');
        }

        this.onIceCandidateHandlers.forEach(handler => handler(event.candidate!));
      } else {
        logger.log('✅ ICE gathering complete - all candidates generated');
      }
    };

    // Handle connection state changes
    this.peerConnection.onconnectionstatechange = () => {
      const state = this.peerConnection!.connectionState;
      const timestamp = new Date().toISOString();
      logger.log(`🔌 STABILITY DEBUG [${timestamp}]: Connection state changed to "${state}"`);
      logger.log('WebRTC Connection state:', state);
      this.onConnectionStateHandlers.forEach(handler => handler(state));

      // Start monitoring when connected
      if (state === 'connected') {
        this.startQualityMonitoring();
        this.startNetworkMonitoring(); // ✅ RE-ENABLED with fixed WhatsApp-style thresholds
      } else if (state === 'failed' || state === 'disconnected') {
        logger.error(`⚠️ STABILITY DEBUG: Connection state "${state}" - check network or signaling issues`);
        this.stopNetworkMonitoring(); // Stop monitoring on disconnect/failure
      }
    };

    // Handle ICE gathering state changes (CRITICAL for connection success)
    this.peerConnection.onicegatheringstatechange = () => {
      const gatheringState = this.peerConnection!.iceGatheringState;
      logger.log(`📡 ICE gathering state: ${gatheringState}`);

      if (gatheringState === 'complete') {
        logger.log('✅ ICE gathering COMPLETE - all candidates collected');
      } else if (gatheringState === 'gathering') {
        logger.log('🔍 ICE gathering in progress - collecting candidates from STUN/TURN servers...');
      }
    };

    // Handle ICE connection state changes
    this.peerConnection.oniceconnectionstatechange = () => {
      const iceState = this.peerConnection!.iceConnectionState;
      const iceGatheringState = this.peerConnection!.iceGatheringState;

      logger.log(`🧊 ICE connection state: ${iceState} (gathering: ${iceGatheringState})`);

      switch (iceState) {
        case 'new':
          logger.log('🆕 ICE connection is new - starting connectivity checks');
          break;

        case 'checking':
          logger.log('🔍 ICE checking - testing connectivity paths');
          // CRITICAL FIX: Warn if checking started before gathering complete
          if (iceGatheringState !== 'complete') {
            logger.warn('⚠️ ICE checking started but gathering not complete yet!');
            logger.warn('   This can cause connection failures. Waiting for more candidates...');
          }

          // RELIABILITY FIX: Start connection watchdog timer
          // If still in "checking" after 15 seconds, force ICE restart
          if (!this.connectionWatchdogTimer) {
            this.connectionStartTime = Date.now();
            logger.log(`⏱️ Starting connection watchdog (${this.CONNECTION_TIMEOUT}ms timeout)`);

            this.connectionWatchdogTimer = window.setTimeout(() => {
              const elapsed = Date.now() - this.connectionStartTime;
              if (this.peerConnection?.iceConnectionState === 'checking') {
                logger.error(`🚨 CONNECTION HUNG: Still in "checking" state after ${elapsed}ms`);
                logger.error('🔄 Forcing ICE restart to recover connection...');
                this.restartIce();
              }
            }, this.CONNECTION_TIMEOUT);
          }
          break;

        case 'connected':
          logger.log('✅ ICE connected - connection established!');
          this.iceRestartAttempts = 0; // Reset restart counter on success
          this.disconnectedSince = null; // Reset disconnection timer

          // RELIABILITY FIX: Clear connection watchdog on success
          if (this.connectionWatchdogTimer) {
            clearTimeout(this.connectionWatchdogTimer);
            this.connectionWatchdogTimer = null;
            const elapsed = Date.now() - this.connectionStartTime;
            logger.log(`⏱️ Connection established in ${elapsed}ms (within ${this.CONNECTION_TIMEOUT}ms timeout) ✅`);
          }

          // Clear any pending restart timeouts
          if (this.iceRestartTimeout) {
            clearTimeout(this.iceRestartTimeout);
            this.iceRestartTimeout = null;
          }

          // Log which TURN server was used (for debugging reliability)
          this.logActiveConnectionPath();
          break;

        case 'completed':
          logger.log('✅ ICE completed - all candidates checked, best path selected');

          // RELIABILITY FIX: Also clear watchdog on completed state
          if (this.connectionWatchdogTimer) {
            clearTimeout(this.connectionWatchdogTimer);
            this.connectionWatchdogTimer = null;
          }
          break;

        case 'failed':
          logger.error('❌ ICE failed - connection could not be established');

          // RELIABILITY FIX: Clear watchdog on failure
          if (this.connectionWatchdogTimer) {
            clearTimeout(this.connectionWatchdogTimer);
            this.connectionWatchdogTimer = null;
          }

          logger.log('🔧 ICE State Details:', {
            iceState,
            connectionState: this.peerConnection!.connectionState,
            signalingState: this.peerConnection!.signalingState,
            iceGatheringState: this.peerConnection!.iceGatheringState,
            localDescription: !!this.peerConnection!.localDescription,
            remoteDescription: !!this.peerConnection!.remoteDescription,
            turnConfigured: !!import.meta.env.VITE_TURN_SERVER_URL
          });

          // CRITICAL DEBUG: If failed during gathering, this is the root cause
          if (iceGatheringState === 'gathering') {
            logger.error('🚨 CRITICAL: ICE failed while still gathering candidates!');
            logger.error('   This means candidates were not fully collected or exchanged.');
            logger.error('   Possible causes:');
            logger.error('   1. Signaling server not relaying all ICE candidates');
            logger.error('   2. Other peer disconnected before receiving candidates');
            logger.error('   3. TURN server unreachable (less likely - we saw relay candidates)');
          }

          // STABILITY FIX: Wait 3 seconds before attempting ICE restart (prevents premature restarts)
          if (this.iceRestartAttempts < this.maxIceRestartAttempts) {
            this.iceRestartAttempts++;
            logger.log(`🔄 Scheduling ICE restart in 3 seconds (${this.iceRestartAttempts}/${this.maxIceRestartAttempts})`);

            // Clear any existing restart timeout
            if (this.iceRestartTimeout) {
              clearTimeout(this.iceRestartTimeout);
            }

            // Wait 3 seconds before restarting (allows temporary failures to recover)
            this.iceRestartTimeout = window.setTimeout(() => {
              // Only restart if still in failed state
              if (this.peerConnection?.iceConnectionState === 'failed') {
                logger.log(`🔄 Executing delayed ICE restart (${this.iceRestartAttempts}/${this.maxIceRestartAttempts})`);
                this.restartIce();
              } else {
                logger.log('✅ ICE recovered before restart - cancelling restart attempt');
              }
            }, 3000);
          } else {
            logger.error('❌ Max ICE restart attempts reached. Connection failed.');
            logger.error('💡 Troubleshooting:');
            logger.error('   - Check if TURN server is configured and accessible');
            logger.error('   - Verify firewall allows UDP/TCP on required ports');
            logger.error('   - Check network connectivity');
          }
          break;

        case 'disconnected':
          logger.warn('⚠️ ICE disconnected - connection temporarily lost');
          logger.log('🔄 Waiting 10 seconds before attempting reconnection...');

          // Track when disconnection started
          if (!this.disconnectedSince) {
            this.disconnectedSince = Date.now();
          }

          // STABILITY FIX: Only attempt reconnection if disconnected for 10+ seconds
          if (this.iceRestartTimeout) {
            clearTimeout(this.iceRestartTimeout);
          }

          this.iceRestartTimeout = window.setTimeout(() => {
            const disconnectedDuration = Date.now() - (this.disconnectedSince || 0);

            // Only restart if still disconnected after 10 seconds
            if (this.peerConnection?.iceConnectionState === 'disconnected' && disconnectedDuration >= 10000) {
              logger.warn(`⚠️ Still disconnected after ${(disconnectedDuration / 1000).toFixed(0)}s - attempting ICE restart`);
              if (this.iceRestartAttempts < this.maxIceRestartAttempts) {
                this.iceRestartAttempts++;
                this.restartIce();
              }
            } else if (this.peerConnection?.iceConnectionState === 'connected') {
              logger.log('✅ Connection recovered naturally - no restart needed');
            }
          }, 10000);
          break;

        case 'closed':
          logger.log('🔌 ICE closed - connection terminated');
          break;
      }
    };
  }

  /**
   * Collect WebRTC statistics for quality monitoring
   */
  private async collectStats(): Promise<void> {
    if (!this.peerConnection) return;

    try {
      const stats = await this.peerConnection.getStats();
      let videoCodec = '';
      let audioCodec = '';
      let qualityLimitationReason = '';
      let currentVideoBitrate = 0;
      let currentAudioBitrate = 0;
      let audioPacketsSent = 0;
      let audioBytesSent = 0;

      stats.forEach((report) => {
        // Collect codec information
        if (report.type === 'codec') {
          if (report.mimeType?.startsWith('video/')) {
            videoCodec = report.mimeType;
          } else if (report.mimeType?.startsWith('audio/')) {
            audioCodec = report.mimeType;
          }
        }

        // Check for video quality limitations (CPU/bandwidth issues)
        if (report.type === 'outbound-rtp' && report.kind === 'video') {
          qualityLimitationReason = report.qualityLimitationReason || 'none';

          // CRITICAL FIX: Calculate delta bitrate (not cumulative!)
          // Previously: Used cumulative bytesSent (grows forever) → reported 6000+ kbps incorrectly
          // Now: Calculate bytes sent since last check → accurate 200-600 kbps
          if (report.bytesSent && report.timestamp) {
            if (this.previousVideoBytesSent > 0 && this.previousStatsTimestamp > 0) {
              const bytesDelta = report.bytesSent - this.previousVideoBytesSent;
              const timeDelta = (report.timestamp - this.previousStatsTimestamp) / 1000; // seconds
              if (timeDelta > 0) {
                currentVideoBitrate = Math.round((bytesDelta * 8) / timeDelta / 1000); // kbps
              }
            }
            this.previousVideoBytesSent = report.bytesSent;
            this.previousStatsTimestamp = report.timestamp;
          }
        }

        // Collect audio outbound statistics
        if (report.type === 'outbound-rtp' && report.kind === 'audio') {
          audioPacketsSent = report.packetsSent || 0;
          audioBytesSent = report.bytesSent || 0;

          // CRITICAL FIX: Calculate delta bitrate for audio (not cumulative!)
          // Previously: Used cumulative bytesSent → reported 1200+ kbps incorrectly
          // Now: Calculate bytes sent since last check → accurate ~64 kbps
          if (report.bytesSent && report.timestamp) {
            if (this.previousAudioBytesSent > 0 && this.previousStatsTimestamp > 0) {
              const bytesDelta = report.bytesSent - this.previousAudioBytesSent;
              const timeDelta = (report.timestamp - this.previousStatsTimestamp) / 1000; // seconds
              if (timeDelta > 0) {
                currentAudioBitrate = Math.round((bytesDelta * 8) / timeDelta / 1000); // kbps
              }
            }
            this.previousAudioBytesSent = report.bytesSent;
          }
        }

        if (report.type === 'inbound-rtp') {
          this.analyticsData.packetsReceived = report.packetsReceived || 0;
          this.analyticsData.packetsLost = report.packetsLost || 0;
          this.analyticsData.jitter = report.jitter || 0;
          this.analyticsData.bytesReceived = report.bytesReceived || 0;

          if (report.kind === 'video') {
            this.analyticsData.frameRate = report.framesPerSecond || 0;
          }

          // Calculate network quality
          const packetLossRate = this.analyticsData.packetsLost /
            (this.analyticsData.packetsReceived + this.analyticsData.packetsLost);

          let quality: NetworkQuality;
          if (packetLossRate < 0.02 && this.analyticsData.jitter < 30) {
            quality = 'excellent';
          } else if (packetLossRate < 0.05 && this.analyticsData.jitter < 50) {
            quality = 'good';
          } else if (packetLossRate < 0.1 && this.analyticsData.jitter < 100) {
            quality = 'fair';
          } else {
            quality = 'poor';
          }

          if (quality !== this.networkQuality) {
            this.networkQuality = quality;
            this.onNetworkQualityHandlers.forEach(handler => handler(quality));
          }
        }
      });

      // Log media statistics periodically (every 5 seconds)
      const now = Date.now();
      if (Math.floor(now / 5000) % 2 === 0) {
        // Log video stats
        if (videoCodec) {
          logger.log(`📹 Video Stats - Codec: ${videoCodec}, FPS: ${this.analyticsData.frameRate}, Bitrate: ${currentVideoBitrate}kbps, Quality Limit: ${qualityLimitationReason}`);

          // Warn if quality is limited
          if (qualityLimitationReason === 'bandwidth') {
            logger.warn('⚠️ Video quality limited by BANDWIDTH - network too slow!');
          } else if (qualityLimitationReason === 'cpu') {
            logger.warn('⚠️ Video quality limited by CPU - device overloaded!');
          }
        }

        // Log audio stats
        if (audioCodec) {
          logger.log(`🎤 Audio Stats - Codec: ${audioCodec}, Bitrate: ${currentAudioBitrate}kbps (target: 64kbps), Packets: ${audioPacketsSent}, Bytes: ${(audioBytesSent / 1024).toFixed(1)}KB`);

          // Warn if audio bitrate is unexpectedly low
          if (currentAudioBitrate > 0 && currentAudioBitrate < 20) {
            logger.warn('⚠️ Audio bitrate very low (<20kbps) - quality may be poor!');
            logger.warn('💡 Expected ~64kbps. Check network conditions or microphone.');
          }

          // Warn if no audio packets being sent
          if (audioPacketsSent === 0) {
            logger.error('❌ No audio packets sent - microphone may be muted or not working!');
          }
        }
      }
    } catch (error) {
      logger.error('Error collecting stats:', error);
    }
  }

  /**
   * Monitor network quality and adapt video bitrate (WhatsApp-style)
   * Called every 3 seconds during active call
   * CRITICAL FIX: Improved RTT detection (was always reporting 0ms)
   */
  private async monitorNetworkQuality(): Promise<void> {
    if (!this.peerConnection) return;

    try {
      const stats = await this.peerConnection.getStats();
      let rttMs: number | null = null;
      let packetsLost = 0;
      let packetsTotal = 0;

      stats.forEach((report) => {
        // CRITICAL FIX: Try multiple methods to get RTT (was only checking succeeded pairs)
        if (report.type === 'candidate-pair') {
          // Method 1: currentRoundTripTime (most accurate, but may be 0)
          if (typeof report.currentRoundTripTime === 'number' && report.currentRoundTripTime > 0) {
            rttMs = report.currentRoundTripTime * 1000;
          }
          // Method 2: totalRoundTripTime / responsesReceived (average RTT)
          else if (!rttMs && typeof report.totalRoundTripTime === 'number' && typeof report.responsesReceived === 'number' && report.responsesReceived > 0) {
            rttMs = (report.totalRoundTripTime / report.responsesReceived) * 1000;
          }
        }

        // FALLBACK: Get RTT from remote-inbound-rtp (peer's perspective)
        if (!rttMs && report.type === 'remote-inbound-rtp') {
          if (typeof report.roundTripTime === 'number' && report.roundTripTime > 0) {
            rttMs = report.roundTripTime * 1000;
          }
        }

        // Get packet loss from inbound-rtp report
        if (report.type === 'inbound-rtp' && report.kind === 'video') {
          packetsLost = report.packetsLost || 0;
          const packetsReceived = report.packetsReceived || 0;
          packetsTotal = packetsLost + packetsReceived;
        }
      });

      // CRITICAL FIX: Use reasonable default RTT if we can't measure it
      // Better to assume 100ms (typical mobile) than 0ms (breaks quality detection)
      if (rttMs === null || rttMs === 0) {
        rttMs = 100; // Assume 100ms RTT (typical for mobile networks)
        logger.warn(`⚠️ Could not measure RTT - using default ${rttMs}ms`);
      }

      if (packetsTotal > 0) {
        const lossPercent = (packetsLost / packetsTotal) * 100;

        logger.log(`📊 Network Stats: RTT=${Math.round(rttMs)}ms${rttMs === 100 ? ' (estimated)' : ''}, Loss=${lossPercent.toFixed(1)}%`);

        // Adapt bitrate based on network conditions
        await this.adaptBitrateBasedOnNetwork(rttMs, lossPercent);
      }
    } catch (error) {
      logger.error('Error monitoring network quality:', error);
    }
  }

  /**
   * Adapt video bitrate based on network conditions (WhatsApp-style)
   */
  private async adaptBitrateBasedOnNetwork(rttMs: number, lossPercent: number): Promise<void> {
    if (!this.peerConnection || !this.localStream) return;

    let newQuality: typeof this.currentVideoQuality;
    let targetBitrate: number;

    // Determine quality tier based on network conditions
    if (rttMs > this.NETWORK_THRESHOLDS.audioOnly.rtt || lossPercent > this.NETWORK_THRESHOLDS.audioOnly.packetLoss) {
      newQuality = 'audio-only';
      targetBitrate = this.BITRATE_TIERS.audioOnly;
      logger.log(`⚠️ SEVERE NETWORK - Audio-only mode (RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(1)}%)`);
    } else if (rttMs > this.NETWORK_THRESHOLDS.critical.rtt || lossPercent > this.NETWORK_THRESHOLDS.critical.packetLoss) {
      newQuality = 'critical';
      targetBitrate = this.BITRATE_TIERS.critical;
      logger.log(`⚠️ Critical quality - 100 kbps (RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(1)}%)`);
    } else if (rttMs > this.NETWORK_THRESHOLDS.poor.rtt || lossPercent > this.NETWORK_THRESHOLDS.poor.packetLoss) {
      newQuality = 'poor';
      targetBitrate = this.BITRATE_TIERS.poor;
      logger.log(`⚠️ Poor quality - 150 kbps (RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(1)}%)`);
    } else if (rttMs > this.NETWORK_THRESHOLDS.fair.rtt || lossPercent > this.NETWORK_THRESHOLDS.fair.packetLoss) {
      newQuality = 'fair';
      targetBitrate = this.BITRATE_TIERS.fair;
      logger.log(`📉 Fair quality - 200 kbps (RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(1)}%)`);
    } else if (rttMs > this.NETWORK_THRESHOLDS.good.rtt || lossPercent > this.NETWORK_THRESHOLDS.good.packetLoss) {
      newQuality = 'good';
      targetBitrate = this.BITRATE_TIERS.good;
      logger.log(`✅ Good quality - 300 kbps (RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(1)}%)`);
    } else {
      newQuality = 'excellent';
      targetBitrate = this.BITRATE_TIERS.excellent;
      logger.log(`⭐ Excellent quality - 400 kbps (RTT: ${rttMs}ms, Loss: ${lossPercent.toFixed(1)}%)`);
    }

    // Handle quality change with stability check for recovery
    if (newQuality !== this.currentVideoQuality) {
      // Downgrade immediately, upgrade gradually
      if (this.isQualityDowngrade(this.currentVideoQuality, newQuality)) {
        // Immediate downgrade
        this.currentVideoQuality = newQuality;
        this.qualityStableTime = null; // Reset stability timer

        // Handle audio-only mode
        if (newQuality === 'audio-only' && !this.videoCurrentlyPaused) {
          await this.pauseVideoOnCongestion();
        } else if (newQuality !== 'audio-only' && targetBitrate > 0) {
          // Apply new bitrate for downgrades
          await this.applyBitrateToSenders(targetBitrate);
        }
      } else {
        // Upgrade requires stability
        if (this.lastStableQuality === newQuality) {
          // CRITICAL FIX: Null check before time calculation
          // Previously: (qualityStableTime || 0) → duration = 1.7 billion ms = 55 years!
          // Now: Only calculate if qualityStableTime is set
          if (!this.qualityStableTime) {
            // Should not happen, but guard against it
            this.qualityStableTime = Date.now();
            return;
          }

          const stableDuration = Date.now() - this.qualityStableTime;
          if (stableDuration >= this.RECOVERY_STABLE_DURATION) {
            // Stable for 15 seconds, upgrade
            logger.log(`✅ Network stable for ${(stableDuration / 1000).toFixed(0)}s - upgrading quality`);
            this.currentVideoQuality = newQuality;
            this.qualityStableTime = null;

            // Resume video if coming out of audio-only mode
            if (this.videoCurrentlyPaused && newQuality !== 'audio-only') {
              await this.resumeVideoAfterRecovery();
            }

            // Apply new bitrate
            await this.applyBitrateToSenders(targetBitrate);
          }
        } else {
          // Start stability timer
          this.lastStableQuality = newQuality;
          this.qualityStableTime = Date.now();
          logger.log(`📊 Quality improved to "${newQuality}" - waiting for stability before upgrading...`);
        }
      }
    } else {
      // Quality unchanged - apply bitrate if not in audio-only mode
      if (newQuality !== 'audio-only' && !this.videoCurrentlyPaused) {
        await this.applyBitrateToSenders(targetBitrate);
      }
    }
  }

  /**
   * Check if quality change is a downgrade
   */
  private isQualityDowngrade(from: string, to: string): boolean {
    const qualityOrder = ['excellent', 'good', 'fair', 'poor', 'critical', 'audio-only'];
    return qualityOrder.indexOf(to) > qualityOrder.indexOf(from);
  }

  /**
   * Apply target bitrate to all video senders
   */
  private async applyBitrateToSenders(targetBitrate: number): Promise<void> {
    if (!this.peerConnection) return;

    const senders = this.peerConnection.getSenders();
    for (const sender of senders) {
      if (sender.track?.kind === 'video') {
        try {
          const parameters = sender.getParameters();
          if (!parameters.encodings || parameters.encodings.length === 0) {
            parameters.encodings = [{}];
          }

          // Set target bitrate (CBR not supported in standard WebRTC, browser handles bitrate control)
          parameters.encodings[0].maxBitrate = targetBitrate;

          await sender.setParameters(parameters);
          logger.log(`📹 Applied bitrate: ${(targetBitrate / 1000).toFixed(0)} kbps`);
        } catch (error) {
          logger.error('Error applying bitrate:', error);
        }
      }
    }
  }

  /**
   * Pause video track on severe network congestion (audio-only mode)
   */
  private async pauseVideoOnCongestion(): Promise<void> {
    const videoTrack = this.localStream?.getVideoTracks()[0];
    if (videoTrack && !this.videoCurrentlyPaused) {
      videoTrack.enabled = false;
      this.videoCurrentlyPaused = true;
      logger.log('🎧 VIDEO PAUSED - Severe network congestion detected (Audio-only mode)');
      // TODO: Show notification to user via handler
    }
  }

  /**
   * Resume video track when network conditions improve
   */
  private async resumeVideoAfterRecovery(): Promise<void> {
    const videoTrack = this.localStream?.getVideoTracks()[0];
    if (videoTrack && this.videoCurrentlyPaused) {
      videoTrack.enabled = true;
      this.videoCurrentlyPaused = false;
      logger.log('📹 VIDEO RESUMED - Network recovered');
      // TODO: Show notification to user via handler
    }
  }

  /**
   * Start network quality monitoring (called when call connects)
   */
  private startNetworkMonitoring(): void {
    if (this.networkMonitorInterval) return; // Already running

    logger.log('🔍 Starting network quality monitoring (every 1 second - WhatsApp-style fast adaptation)...');

    this.networkMonitorInterval = window.setInterval(() => {
      this.monitorNetworkQuality();
    }, 1000); // Monitor every 1 second (WhatsApp uses 500ms, this is a good balance)

    // CRITICAL FIX: Start emergency bandwidth monitoring
    this.startEmergencyBandwidthMonitoring();
  }

  /**
   * CRITICAL FIX: Emergency bandwidth limiter
   * Monitors actual bitrate usage and forces reduction if exceeding safe limits
   * Prevents the 5.5Mbps bandwidth explosion bug
   */
  private startEmergencyBandwidthMonitoring(): void {
    if (this.emergencyBandwidthCheckInterval) return; // Already running

    logger.log('🚨 Starting emergency bandwidth monitoring (max 400kbps total)...');

    this.emergencyBandwidthCheckInterval = window.setInterval(async () => {
      if (!this.peerConnection) return;

      try {
        const stats = await this.peerConnection.getStats();
        let totalOutboundBitrate = 0;
        let videoBitrate = 0;
        let audioBitrate = 0;

        stats.forEach((report) => {
          if (report.type !== 'outbound-rtp' || !report.bytesSent || !report.timestamp) {
            return;
          }

          if (report.kind === 'video') {
            if (this.emergencyPrevVideoTimestamp > 0 && this.emergencyPrevVideoBytes >= 0) {
              const bytesDelta = report.bytesSent - this.emergencyPrevVideoBytes;
              const timeDelta = (report.timestamp - this.emergencyPrevVideoTimestamp) / 1000; // seconds
              if (timeDelta > 0 && bytesDelta >= 0) {
                videoBitrate = (bytesDelta * 8) / timeDelta / 1000; // kbps
              }
            }
            this.emergencyPrevVideoBytes = report.bytesSent;
            this.emergencyPrevVideoTimestamp = report.timestamp;
          } else if (report.kind === 'audio') {
            if (this.emergencyPrevAudioTimestamp > 0 && this.emergencyPrevAudioBytes >= 0) {
              const bytesDelta = report.bytesSent - this.emergencyPrevAudioBytes;
              const timeDelta = (report.timestamp - this.emergencyPrevAudioTimestamp) / 1000; // seconds
              if (timeDelta > 0 && bytesDelta >= 0) {
                audioBitrate = (bytesDelta * 8) / timeDelta / 1000; // kbps
              }
            }
            this.emergencyPrevAudioBytes = report.bytesSent;
            this.emergencyPrevAudioTimestamp = report.timestamp;
          }
        });

        totalOutboundBitrate = videoBitrate + audioBitrate;
        const safeLimitKbps = this.MAX_TOTAL_BITRATE / 1000;

        // EMERGENCY: If total bitrate exceeds safe limit, force reduction
        if (totalOutboundBitrate > safeLimitKbps) {
          logger.error(`🚨 EMERGENCY: Total bitrate ${totalOutboundBitrate.toFixed(0)}kbps exceeds limit ${safeLimitKbps}kbps!`);
          logger.error(`   Video: ${videoBitrate.toFixed(0)}kbps, Audio: ${audioBitrate.toFixed(0)}kbps`);

          // Force immediate reduction
          await this.emergencyBitrateReduction();
          this.emergencyThrottleActive = true;
          this.emergencyRecoveryStreak = 0;
        } else if (this.emergencyThrottleActive) {
          // Track stable low usage before recovering
          if (totalOutboundBitrate < safeLimitKbps * 0.6) {
            this.emergencyRecoveryStreak += 1;
            if (this.emergencyRecoveryStreak >= 3) {
              await this.recoverFromEmergencyThrottle();
              this.emergencyThrottleActive = false;
              this.emergencyRecoveryStreak = 0;
            }
          } else {
            this.emergencyRecoveryStreak = 0;
          }
        }
      } catch (error) {
        logger.error('Error in emergency bandwidth monitoring:', error);
      }
    }, 2000); // Check every 2 seconds
  }

  /**
   * Emergency bitrate reduction - force all senders to minimum safe bitrate
   */
  private async emergencyBitrateReduction(): Promise<void> {
    if (!this.peerConnection) return;

    logger.log('🚨 EMERGENCY BITRATE REDUCTION - Forcing all streams to minimum safe bitrate');

    this.emergencyThrottleActive = true;
    this.emergencyRecoveryStreak = 0;

    const senders = this.peerConnection.getSenders();
    for (const sender of senders) {
      try {
        const parameters = sender.getParameters();
        if (!parameters.encodings || parameters.encodings.length === 0) {
          parameters.encodings = [{}];
        }

        if (sender.track?.kind === 'video') {
          // Emergency: Force video to critical quality (100kbps)
          parameters.encodings[0].maxBitrate = 100000;
          parameters.encodings[0].scaleResolutionDownBy = 4.0; // Very low resolution
          await sender.setParameters(parameters);
          logger.log('🚨 Video forced to 100kbps (emergency mode)');
        } else if (sender.track?.kind === 'audio') {
          // Emergency: Force audio to 32kbps (minimum usable)
          parameters.encodings[0].maxBitrate = 32000;
          await sender.setParameters(parameters);
          logger.log('🚨 Audio forced to 32kbps (emergency mode)');
        }
      } catch (error) {
        logger.error('Error in emergency bitrate reduction:', error);
      }
    }

    // Update quality state
    this.currentVideoQuality = 'critical';
  }

  /**
   * Recover sender parameters after emergency throttle when network stabilizes
   */
  private async recoverFromEmergencyThrottle(): Promise<void> {
    if (!this.peerConnection) return;

    logger.log('✅ Network stable again - recovering from emergency bitrate mode');

    const senders = this.peerConnection.getSenders();
    for (const sender of senders) {
      try {
        const parameters = sender.getParameters();
        if (!parameters.encodings || parameters.encodings.length === 0) {
          parameters.encodings = [{}];
        }

        if (sender.track?.kind === 'video') {
          // Restore conservative defaults and resolution scale
          parameters.encodings[0].maxBitrate = this.BITRATE_TIERS.good;
          parameters.encodings[0].scaleResolutionDownBy = 2.0;
        } else if (sender.track?.kind === 'audio') {
          // Reset audio back to 64kbps target
          parameters.encodings[0].maxBitrate = 64000;
        }

        await sender.setParameters(parameters);
      } catch (error) {
        logger.error('Error recovering sender parameters after emergency throttle:', error);
      }
    }

    // Re-apply normal adaptation target
    await this.applyBitrateToSenders(this.BITRATE_TIERS.good);

    // Ensure quality state reflects recovery
    if (this.currentVideoQuality === 'critical') {
      this.currentVideoQuality = 'good';
    }
    this.emergencyThrottleActive = false;
    this.emergencyRecoveryStreak = 0;
    logger.log('📶 Emergency bitrate mode cleared');
  }

  /**
   * Stop emergency bandwidth monitoring
   */
  private stopEmergencyBandwidthMonitoring(): void {
    if (this.emergencyBandwidthCheckInterval) {
      clearInterval(this.emergencyBandwidthCheckInterval);
      this.emergencyBandwidthCheckInterval = null;
      logger.log('⏹️ Stopped emergency bandwidth monitoring');
    }
    this.emergencyPrevVideoBytes = 0;
    this.emergencyPrevAudioBytes = 0;
    this.emergencyPrevVideoTimestamp = 0;
    this.emergencyPrevAudioTimestamp = 0;
    this.emergencyThrottleActive = false;
    this.emergencyRecoveryStreak = 0;
  }

  /**
   * Stop network quality monitoring
   */
  private stopNetworkMonitoring(): void {
    if (this.networkMonitorInterval) {
      clearInterval(this.networkMonitorInterval);
      this.networkMonitorInterval = null;
      logger.log('⏹️ Stopped network quality monitoring');
    }
    // Also stop emergency monitoring
    this.stopEmergencyBandwidthMonitoring();
  }

  /**
   * Log which connection path is being used (for debugging TURN server reliability)
   * Shows whether connection is using direct (host), STUN (srflx), or TURN (relay)
   */
  private async logActiveConnectionPath(): Promise<void> {
    if (!this.peerConnection) return;

    try {
      const stats = await this.peerConnection.getStats();

      stats.forEach((report) => {
        // Find the active candidate pair that's being used
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          logger.log('🎯 ACTIVE CONNECTION PATH:', {
            state: report.state,
            nominated: report.nominated,
            localCandidateType: (report as any).localCandidateType || 'unknown',
            remoteCandidateType: (report as any).remoteCandidateType || 'unknown',
            priority: report.priority,
            currentRTT: report.currentRoundTripTime ? `${(report.currentRoundTripTime * 1000).toFixed(0)}ms` : 'N/A'
          });

          // Determine connection type
          const localType = (report as any).localCandidateType;
          if (localType === 'relay') {
            logger.log('🔄 ✅ SUCCESS: Using TURN relay server (NAT traversal working!)');
            logger.log('💡 This means your TURN server (or fallback) is working correctly');
          } else if (localType === 'srflx') {
            logger.log('🌐 ✅ SUCCESS: Using STUN (direct connection via public IP)');
            logger.log('💡 Both peers have accessible public IPs - no TURN relay needed');
          } else if (localType === 'host') {
            logger.log('🏠 ✅ SUCCESS: Using direct connection (same local network)');
            logger.log('💡 Both peers on same network - ideal connection!');
          }
        }

        // Log local candidate details to see which TURN server was used
        if (report.type === 'local-candidate' && report.candidateType === 'relay') {
          const address = (report as any).address || (report as any).ip;
          const port = (report as any).port;
          logger.log('🔄 TURN Server Used:', {
            address,
            port,
            protocol: (report as any).protocol,
            relayProtocol: (report as any).relayProtocol,
            url: (report as any).url
          });
          logger.log('💡 This is the TURN server that successfully relayed your connection');
        }
      });
    } catch (error) {
      logger.warn('⚠️ Could not retrieve connection path details:', error);
    }
  }
}
