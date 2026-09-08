// Signaling Service - WebSocket connection for WebRTC negotiation
// Fully compatible with backend signaling server specification

import {
  SignalingMessage,
  RegisterMessage,
  OfferMessage,
  AnswerMessage,
  IceCandidateMessage,
  LeaveCallMessage
} from '../types/telecall';
import { logger } from '../utils/logger';

type MessageHandler = (message: SignalingMessage) => void;
type ConnectionStateHandler = (connected: boolean) => void;

export class SignalingService {
  private ws: WebSocket | null = null;
  private url: string;
  private userId: string = '';
  private callId: string = '';
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000; // ms
  private messageHandlers: Map<string, MessageHandler[]> = new Map();
  private connectionStateHandlers: ConnectionStateHandler[] = [];
  private isIntentionallyClosed = false;

  constructor(url?: string) {
    // Auto-detect protocol based on page protocol (ws:// or wss://)
    if (url) {
      this.url = url;
    } else if (import.meta.env.VITE_SIGNALING_SERVER_URL) {
      this.url = import.meta.env.VITE_SIGNALING_SERVER_URL;
    } else {
      // Auto-detect: use wss:// for HTTPS pages, ws:// for HTTP pages
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      this.url = `${protocol}//${window.location.hostname}:8081`;
    }
  }

  /**
   * Connect to the signaling server
   */
  async connect(userId: string, callId: string): Promise<void> {
    this.userId = userId;
    this.callId = callId;
    this.isIntentionallyClosed = false;

    return new Promise((resolve, reject) => {
      let connectionTimeoutId: ReturnType<typeof setTimeout> | null = null;
      let registrationTimeoutId: ReturnType<typeof setTimeout> | null = null;
      let isResolved = false;

      // WebSocket connection timeout (5 seconds)
      connectionTimeoutId = setTimeout(() => {
        if (!isResolved) {
          isResolved = true;
          if (this.ws) {
            this.ws.close();
            this.ws = null;
          }
          reject(new Error('WebSocket connection timeout. Please check your network and try again.'));
        }
      }, 5000);

      try {
        // Simple WebSocket connection (auth happens via register message)
        this.ws = new WebSocket(this.url);

        this.ws.onopen = () => {
          logger.log('✅ SignalingService: WebSocket connected');

          // Clear connection timeout
          if (connectionTimeoutId) {
            clearTimeout(connectionTimeoutId);
            connectionTimeoutId = null;
          }

          this.reconnectAttempts = 0;
          this.notifyConnectionState(true);

          // Send register message immediately after connection
          this.register();

          // Set registration response timeout (5 seconds)
          registrationTimeoutId = setTimeout(() => {
            if (!isResolved) {
              isResolved = true;
              if (this.ws) {
                this.ws.close();
                this.ws = null;
              }
              reject(new Error('Registration timeout. Signaling server did not respond.'));
            }
          }, 5000);
        };

        this.ws.onerror = (error) => {
          logger.error('❌ SignalingService: WebSocket error:', error);
          if (!isResolved) {
            isResolved = true;
            if (connectionTimeoutId) clearTimeout(connectionTimeoutId);
            if (registrationTimeoutId) clearTimeout(registrationTimeoutId);
            reject(new Error('Failed to connect to signaling server'));
          }
        };

        this.ws.onmessage = (event) => {
          try {
            const message: SignalingMessage = JSON.parse(event.data);
            logger.log('📨 SignalingService: Received message:', message.type, message);

            // Handle registration confirmation
            if (message.type === 'registered' && !isResolved) {
              isResolved = true;
              if (registrationTimeoutId) {
                clearTimeout(registrationTimeoutId);
                registrationTimeoutId = null;
              }
              logger.log('✅ SignalingService: Registration confirmed');
              resolve();
            }

            this.handleMessage(message);
          } catch (error) {
            logger.error('❌ SignalingService: Error parsing message:', error);
          }
        };

        this.ws.onclose = () => {
          logger.log('🔌 SignalingService: WebSocket disconnected');

          // Clear any pending timeouts
          if (connectionTimeoutId) clearTimeout(connectionTimeoutId);
          if (registrationTimeoutId) clearTimeout(registrationTimeoutId);

          this.notifyConnectionState(false);

          // If connection was closed before registration completed
          if (!isResolved) {
            isResolved = true;
            reject(new Error('WebSocket connection closed before registration completed'));
          }

          // Attempt to reconnect unless intentionally closed
          if (!this.isIntentionallyClosed && this.reconnectAttempts < this.maxReconnectAttempts) {
            setTimeout(() => {
              this.reconnectAttempts++;
              logger.log(`🔄 SignalingService: Reconnect attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts}`);
              this.connect(this.userId, this.callId).catch(logger.error);
            }, this.reconnectDelay * this.reconnectAttempts);
          }
        };
      } catch (error) {
        if (connectionTimeoutId) clearTimeout(connectionTimeoutId);
        if (registrationTimeoutId) clearTimeout(registrationTimeoutId);
        reject(error);
      }
    });
  }

  /**
   * Register with the signaling server
   */
  private register(): void {
    const message: RegisterMessage = {
      type: 'register',
      userId: this.userId,
      callId: this.callId
    };
    this.send(message);
    logger.log('📤 SignalingService: Sent register message', message);
  }

  /**
   * Disconnect from signaling server
   */
  disconnect(): void {
    this.isIntentionallyClosed = true;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.messageHandlers.clear();
    this.notifyConnectionState(false);
  }

  /**
   * Send a signaling message
   */
  private send(message: SignalingMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      logger.error('❌ SignalingService: Cannot send message - WebSocket not connected');
      throw new Error('Signaling server not connected');
    }

    this.ws.send(JSON.stringify(message));
  }

  /**
   * Send WebRTC offer (doctor → patient)
   */
  sendOffer(offer: RTCSessionDescriptionInit): void {
    const message: OfferMessage = {
      type: 'offer',
      offer: {
        type: 'offer',
        sdp: offer.sdp || ''
      }
    };
    this.send(message);
    logger.log('📤 SignalingService: Sent offer');
  }

  /**
   * Send WebRTC answer (patient → doctor)
   */
  sendAnswer(answer: RTCSessionDescriptionInit): void {
    const message: AnswerMessage = {
      type: 'answer',
      answer: {
        type: 'answer',
        sdp: answer.sdp || ''
      }
    };
    this.send(message);
    logger.log('📤 SignalingService: Sent answer');
  }

  /**
   * Send ICE candidate
   */
  sendIceCandidate(candidate: RTCIceCandidateInit): void {
    const message: IceCandidateMessage = {
      type: 'ice-candidate',
      candidate: {
        candidate: candidate.candidate || '',
        sdpMid: candidate.sdpMid || null,
        sdpMLineIndex: candidate.sdpMLineIndex !== undefined ? candidate.sdpMLineIndex : null
      }
    };
    this.send(message);
    logger.log('📤 SignalingService: Sent ICE candidate');
  }

  /**
   * Send leave call message
   */
  sendLeaveCall(reason: string): void {
    const message: LeaveCallMessage = {
      type: 'leave-call',
      reason
    };
    this.send(message);
    logger.log('📤 SignalingService: Sent leave-call', reason);
  }

  /**
   * Register message handler for specific message type
   */
  on(messageType: SignalingMessage['type'], handler: MessageHandler): void {
    if (!this.messageHandlers.has(messageType)) {
      this.messageHandlers.set(messageType, []);
    }
    this.messageHandlers.get(messageType)!.push(handler);
  }

  /**
   * Unregister message handler
   */
  off(messageType: SignalingMessage['type'], handler: MessageHandler): void {
    const handlers = this.messageHandlers.get(messageType);
    if (handlers) {
      const index = handlers.indexOf(handler);
      if (index > -1) {
        handlers.splice(index, 1);
      }
    }
  }

  /**
   * Register connection state change handler
   */
  onConnectionStateChange(handler: ConnectionStateHandler): void {
    this.connectionStateHandlers.push(handler);
  }

  /**
   * Get current connection state
   */
  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  /**
   * Handle incoming signaling message
   */
  private handleMessage(message: SignalingMessage): void {
    const handlers = this.messageHandlers.get(message.type);
    if (handlers) {
      handlers.forEach(handler => handler(message));
    } else {
      logger.warn(`⚠️ SignalingService: No handler for message type: ${message.type}`);
    }
  }

  /**
   * Notify all connection state handlers
   */
  private notifyConnectionState(connected: boolean): void {
    this.connectionStateHandlers.forEach(handler => handler(connected));
  }
}

// Singleton instance
let signalingServiceInstance: SignalingService | null = null;

export function getSignalingService(): SignalingService {
  if (!signalingServiceInstance) {
    signalingServiceInstance = new SignalingService();
  }
  return signalingServiceInstance;
}
