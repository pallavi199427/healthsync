// Telehealth Video Call Types

export type CallState =
  | 'idle'              // Not in call
  | 'checking_access'   // Verifying assignment/appointment before allowing a call
  | 'unauthorized'       // No appointment today, or not assigned to this patient
  | 'precheck'          // Testing camera/mic/network
  | 'initiating'        // Calling backend API
  | 'ringing'           // Waiting for patient to accept
  | 'connecting'        // WebRTC negotiation in progress
  | 'connected'         // Active call
  | 'reconnecting'      // Temporary network issue
  | 'ending'            // Call ending - cleanup in progress
  | 'ended'             // Call finished successfully
  | 'failed'            // Error occurred
  | 'declined'          // Patient declined the call
  | 'no_answer';        // Patient didn't answer

export type NetworkQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'unknown';

export interface PreCallCheckResult {
  camera: {
    available: boolean;
    deviceId?: string;
    deviceLabel?: string;
    error?: string;
  };
  microphone: {
    available: boolean;
    deviceId?: string;
    deviceLabel?: string;
    error?: string;
  };
  network: {
    quality: NetworkQuality;
    latency?: number; // ms
    error?: string;
  };
  permissions: {
    camera: PermissionState;
    microphone: PermissionState;
  };
}

export interface CallSession {
  callId: string;
  patientId: string;
  doctorId: string;
  startTime: string; // ISO 8601
  endTime?: string;
  duration?: number; // seconds
  status: CallState;
  recordingEnabled: boolean;
  durationLimitSeconds?: number; // Maximum call duration in seconds (e.g., 600 for 10 minutes)
}

export interface CallAnalytics {
  callId: string;
  duration: number; // seconds
  networkQuality: {
    average: NetworkQuality;
    worstQuality: NetworkQuality;
    dropouts: number;
  };
  audioQuality: {
    packetsLost: number;
    packetsReceived: number;
    jitter: number; // ms
  };
  videoQuality: {
    packetsLost: number;
    packetsReceived: number;
    frameRate: number; // avg fps
  };
}

export interface ChatMessage {
  id: string;
  sender: 'doctor' | 'patient';
  message: string;
  timestamp: string; // ISO 8601
  read: boolean;
}

// Signaling message types matching backend specification
export type SignalingMessage =
  | RegisterMessage
  | RegisteredMessage
  | PatientConnectedMessage
  | CallDeclinedMessage
  | OfferMessage
  | AnswerMessage
  | IceCandidateMessage
  | LeaveCallMessage
  | CallEndedMessage
  | ErrorMessage;

export interface RegisterMessage {
  type: 'register';
  userId: string;
  callId: string;
}

export interface RegisteredMessage {
  type: 'registered';
  userId: string;
  callId: string;
  role: 'doctor' | 'patient';
}

export interface PatientConnectedMessage {
  type: 'patient-connected';
  callId: string;
}

export interface CallDeclinedMessage {
  type: 'call-declined';
}

export interface OfferMessage {
  type: 'offer';
  offer: {
    type: 'offer';
    sdp: string;
  };
}

export interface AnswerMessage {
  type: 'answer';
  answer: {
    type: 'answer';
    sdp: string;
  };
}

export interface IceCandidateMessage {
  type: 'ice-candidate';
  candidate: {
    candidate: string;
    sdpMid: string | null;
    sdpMLineIndex: number | null;
  };
}

export interface LeaveCallMessage {
  type: 'leave-call';
  reason: string;
}

export interface CallEndedMessage {
  type: 'call-ended';
  reason: string;
}

export interface ErrorMessage {
  type: 'error';
  error: string;
  code?: number;
}

export interface MedicationNote {
  id: string;
  timestamp: string;
  medication: string;
  dosage: string;
  note: string;
  addedBy: string;
}

export interface CallNote {
  id: string;
  timestamp: string;
  note: string;
  category: 'general' | 'medication' | 'symptom' | 'action_item';
  addedBy: string;
}

// API Request/Response types
export interface InitiateCallRequest {
  doctorId: string;
  patientId: string;
  callToken: string; // Short-lived token from POST /v1/calls/authorize, verified by the signalling server
  appointmentId?: string;
  callDurationSeconds?: number; // Duration limit selected by doctor (e.g., 600 for 10 minutes)
}

export interface InitiateCallResponse {
  success: boolean;
  callId: string;
  signalingToken: string;
  recordingEnabled: boolean;
  callDurationSeconds?: number; // Echo back the duration from server
  error?: string;
}

export interface TerminateCallRequest {
  callId: string;
  reason: 'doctor_ended' | 'patient_ended' | 'network_failure' | 'timeout';
  duration: number;
}

export interface SubmitAnalyticsRequest {
  callId: string;
  analytics: CallAnalytics;
}
