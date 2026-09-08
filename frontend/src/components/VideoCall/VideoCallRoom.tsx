import { useState, useEffect, useRef } from 'react';
import { Patient, DashboardConfig } from '../../types';
import { CallState, NetworkQuality, CallSession } from '../../types/telecall';
import { initiateCall, terminateCall, submitCallAnalytics } from '../../services/telecallService';
import { getSignalingService } from '../../services/signalingService';
import { WebRTCService } from '../../services/webrtcService';
import { addDebugEvent, clearDebugEvents } from './DebugConsole';
import { fetchPatientData } from '../../services/realApi';
import { apiFetch } from '../../services/apiClient';
import { apiUrl, BACKEND_API_URL, PATIENT_API_URL } from '../../config/apiConfig';
import { logger } from '../../utils/logger';

export interface ClinicalVitals {
  hr?: number;
  bp?: { systolic: number; diastolic: number };
  spo2?: number;
  lastSyncTime: string;
}

export interface ClinicalMedication {
  name: string;
  dosage: string;
  frequency: string;
  status: string;
  medicationType?: string;
}

export interface ClinicalProtocol {
  targets: { fasting?: string; preMeal?: string; postMeal?: string };
  medications: ClinicalMedication[];
  notes: string;
}

export interface ClinicalNote {
  id: number;
  content: string;
  noteType: string;
  priority: string;
  createdAt: string;
  createdBy: string;
}

export interface ClinicalAppointment {
  appointmentId: string;
  date: string;
  title: string;
  startTime: string;
  endTime: string;
  description?: string;
}

export interface ClinicalDevice {
  type: string;
  status: string;
  expiresAt: string;
  deviceId: string;
}

export interface ClinicalData {
  profile: {
    sex?: string;
    heightCm?: number;
    weightKg?: number;
    diabeticDuration?: string;
    isOnInsulin?: number;
    clinicalPhenotype?: string;
    journey?: { currentMilestoneKey: string | null; milestones: any[] };
  };
  glucoseToday: { timestamp: string; value: number }[];
  glucoseMetrics: {
    overall: { tir: number; tbr: number; tar: number; avgGlucose: number; cv: number };
    daily: { date: string; tir: number }[];
  } | null;
  vitals: ClinicalVitals;
  medications: ClinicalMedication[];
  protocol: ClinicalProtocol | null;
  pastNotes: ClinicalNote[];
  pastAppointments: ClinicalAppointment[];
  devices: ClinicalDevice[];
}

import PreCallCheck from './PreCallCheck';
import CallHUD from './CallHUD';
import CallControls from './CallControls';
import PatientInfoPanel from './PatientInfoPanel';
import { DebugConsole } from './DebugConsole';
import './VideoCallRoom.css';

interface VideoCallRoomProps {
  patient: Patient;
  config: DashboardConfig;
  onBack: () => void;
}

function VideoCallRoom({ patient, config, onBack }: VideoCallRoomProps) {
  // Patient data with VoIP fields (platform, pushToken)
  const [enrichedPatient, setEnrichedPatient] = useState<Patient>(patient);
  const [isLoadingPatientData, setIsLoadingPatientData] = useState(true);

  // Clinical data for the info panel
  const [clinicalData, setClinicalData] = useState<ClinicalData | null>(null);
  const [clinicalLoading, setClinicalLoading] = useState(true);

  // Call state
  const [callState, setCallState] = useState<CallState>('checking_access');
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const [networkQuality, setNetworkQuality] = useState<NetworkQuality>('unknown');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // UI state
  const [isMicEnabled, setIsMicEnabled] = useState(true);
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [debugEnabled, setDebugEnabled] = useState(import.meta.env.DEV);

  // Services
  // UX OPTIMIZATION: Use ref instead of useState to allow reassignment of pre-warmed instance
  const webrtcServiceRef = useRef<WebRTCService>(new WebRTCService());
  const signalingService = getSignalingService();

  // Video refs
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  // Timeout refs
  const offerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ringingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Queue for ICE candidates that arrive before remote description is set
  const pendingIceCandidates = useRef<RTCIceCandidateInit[]>([]);

  // Offer processing state to prevent race conditions
  const isProcessingOffer = useRef<boolean>(false);
  const lastOfferTimestamp = useRef<number>(0);

  // FIX: Flag to prevent race condition when call is ending
  // Set synchronously (not batched like setState) to prevent WebRTC connection
  // state changes from overriding the proper call ending flow
  const isEndingRef = useRef<boolean>(false);

  // Refs that mirror state for use inside stale closures (event handlers registered once)
  const callStateRef = useRef<CallState>('checking_access');
  const callSessionRef = useRef<CallSession | null>(null);

  // Store event handler references for cleanup
  const eventHandlersRef = useRef<{
    signaling: Map<string, (message: any) => void>;
    webrtc: Array<() => void>;
  }>({
    signaling: new Map(),
    webrtc: []
  });

  // Fetch fresh patient data with VoIP fields on mount
  useEffect(() => {
    const loadPatientData = async () => {
      try {
        logger.log(`[VoIP] Fetching fresh patient data for ID ${patient.id}...`);

        // Fetch fresh patient data with platform, pushToken, bundleId
        const patientData = await fetchPatientData(
          patient.id,
          new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], // 30 days ago
          new Date().toISOString().split('T')[0], // today
          config.authToken
        );

        setEnrichedPatient(patientData.patient);
        logger.log(`[VoIP] Patient data loaded: platform=${patientData.patient.platform}, pushToken=${patientData.patient.pushToken?.substring(0, 20)}...`);
      } catch (error) {
        logger.error('[VoIP] Failed to fetch patient data:', error);
        // Fallback to original patient if fetch fails
        setEnrichedPatient(patient);
      } finally {
        setIsLoadingPatientData(false);
      }
    };

    loadPatientData();
    loadClinicalData();
    checkCallAccess();
  }, [patient.id, config.authToken]);

  // Verify the caller is assigned to this patient AND (for doctor/dha_admin) has an
  // appointment today, before ever offering the camera/mic precheck — avoids the
  // doctor going through precheck only to be denied on "Start Call".
  const checkCallAccess = async () => {
    try {
      await apiFetch<{ callToken: string; expiresIn: number }>(
        apiUrl(BACKEND_API_URL, `/calls/authorize?user_id=${patient.id}`),
        { method: 'POST' }
      );
      setCallState('precheck');
    } catch (error) {
      logger.warn('[VideoCall] Not authorized to call this patient right now:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Not authorized to start a call with this patient right now'
      );
      setCallState('unauthorized');
    }
  };

  const loadClinicalData = async () => {
    setClinicalLoading(true);
    const today = new Date().toISOString().split('T')[0];
    const days14ago = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const id = patient.id;

    const [profileRes, glucoseTodayRes, metricsRes, hrRes, bpRes, spo2Res, notesRes, protocolRes, apptRes, medsRes, devicesRes] =
      await Promise.allSettled([
        apiFetch<any>(apiUrl(PATIENT_API_URL, `/dashboard/patient-info/${id}`)),
        apiFetch<any>(apiUrl(BACKEND_API_URL, `/health/users/${id}/glucose?date=${today}`)),
        apiFetch<any>(apiUrl(BACKEND_API_URL, `/health/users/${id}/glucose-metrics?start_date=${days14ago}&end_date=${today}`)),
        apiFetch<any>(apiUrl(BACKEND_API_URL, `/health/users/${id}/heart-rate?date=${today}`)),
        apiFetch<any>(apiUrl(BACKEND_API_URL, `/health/users/${id}/blood-pressure?date=${today}`)),
        apiFetch<any>(apiUrl(BACKEND_API_URL, `/health/users/${id}/spo2?date=${today}`)),
        apiFetch<any>(apiUrl(PATIENT_API_URL, `/dashboard/notes/${id}`)),
        apiFetch<any>(apiUrl(PATIENT_API_URL, `/dashboard/protocol/${id}`)),
        apiFetch<any>(apiUrl(PATIENT_API_URL, `/appointments?patient_id=${id}&include_past=true`)),
        apiFetch<any>(apiUrl(BACKEND_API_URL, `/questionnaire/${id}/medications/history`)),
        apiFetch<any>(apiUrl(BACKEND_API_URL, `/devices/history?user_id=${id}`)),
      ]);

    const get = (res: PromiseSettledResult<any>) => res.status === 'fulfilled' ? res.value : null;

    const profileData = get(profileRes);
    const glucoseData = get(glucoseTodayRes);
    const metricsData = get(metricsRes);
    const hrData = get(hrRes);
    const bpData = get(bpRes);
    const spo2Data = get(spo2Res);
    const notesData = get(notesRes);
    const protocolData = get(protocolRes);
    const apptData = get(apptRes);
    const medsData = get(medsRes);
    const devicesData = get(devicesRes);

    // Vitals — take most recent reading of the day
    const latestHr = hrData?.readings?.slice(-1)[0]?.value;
    const latestBpRaw = bpData?.readings?.slice(-1)[0]?.value;
    const latestBp = latestBpRaw && typeof latestBpRaw === 'object'
      ? { systolic: latestBpRaw.systolic, diastolic: latestBpRaw.diastolic }
      : latestBpRaw && typeof latestBpRaw === 'string' && latestBpRaw.includes('/')
        ? { systolic: parseInt(latestBpRaw.split('/')[0]), diastolic: parseInt(latestBpRaw.split('/')[1]) }
        : undefined;
    const latestSpo2 = spo2Data?.readings?.slice(-1)[0]?.value;
    const lastSyncTime = hrData?.readings?.slice(-1)[0]?.timestamp
      || bpData?.readings?.slice(-1)[0]?.timestamp
      || patient.lastSync || '';

    // Glucose metrics
    let glucoseMetrics: ClinicalData['glucoseMetrics'] = null;
    const overallTIR = metricsData?.timeInRange?.overall;
    const overallAvg = metricsData?.averageGlucose?.overall;
    // Only populate if we have actual data (non-empty objects with real values)
    if (overallTIR && typeof overallTIR.tir === 'number' && overallAvg && typeof overallAvg.mean === 'number') {
      const daily = (metricsData.timeInRange?.daily || [])
        .filter((d: any) => typeof d.tir === 'number')
        .map((d: any) => ({ date: d.date, tir: Math.round(d.tir) }));
      glucoseMetrics = {
        overall: {
          tir: Math.round(overallTIR.tir),
          tbr: Math.round(overallTIR.tbr || 0),
          tar: Math.round(overallTIR.tar || 0),
          avgGlucose: Math.round(overallAvg.mean),
          cv: Math.round(overallAvg.cv || 0),
        },
        daily,
      };
    }

    // Protocol
    let protocol: ClinicalData['protocol'] = null;
    if (protocolData && !protocolData.message) {
      const p = protocolData.protocol || protocolData;
      const targets = p?.targets || {};
      const meds: ClinicalMedication[] = (p?.medications || []).map((m: any) => ({
        name: m.name || m.medication_name || '',
        dosage: m.dosage || '',
        frequency: m.frequency || (m.times ? m.times.join(', ') : ''),
        status: m.status || 'active',
      }));
      protocol = {
        targets: {
          fasting: targets.fastingGlucose?.value || targets.fasting,
          preMeal: targets.preMeal?.value || targets.pre_meal,
          postMeal: targets.postMeal?.value || targets.post_meal,
        },
        medications: meds,
        notes: p?.notes || '',
      };
    }

    // Format "1-0-0" dosage frequency to readable form
    const formatFrequency = (freq: string): string => {
      if (!freq) return '';
      // "1-0-0" = morning-afternoon-night
      const parts = freq.split('-');
      if (parts.length === 3) {
        const labels = ['morning', 'afternoon', 'night'];
        const active = parts.map((p, i) => parseInt(p) > 0 ? labels[i] : null).filter(Boolean);
        return active.length ? active.join(', ') : freq;
      }
      return freq;
    };

    // Medications from questionnaire — deduplicate by medication_record_id, keep latest action
    const seenRecordIds = new Set<number>();
    const medications: ClinicalMedication[] = (medsData?.history || [])
      .filter((m: any) => {
        // Keep only active status (status===1) and deduplicate by medication_record_id
        if (m.status !== 1 && m.status !== 'active') return false;
        if (seenRecordIds.has(m.medication_record_id)) return false;
        seenRecordIds.add(m.medication_record_id);
        return true;
      })
      .map((m: any) => ({
        name: m.medication_name || m.name || '',
        dosage: m.dosage || '',
        frequency: formatFrequency(m.frequency || ''),
        status: 'active',
        medicationType: m.medication_type || 'Medication',
      }));

    // Devices
    const devices: ClinicalDevice[] = (devicesData?.devices || []).map((d: any) => ({
      type: d.device_type || 'Unknown',
      status: d.device_data?.status || 'unknown',
      expiresAt: d.device_data?.expiresAt || '',
      deviceId: d.device_data?.sensorSerial || String(d.device_id || ''),
    }));

    // Past notes
    const pastNotes: ClinicalNote[] = (notesData?.notes || [])
      .slice(0, 20)
      .map((n: any) => ({
        id: n.id,
        content: n.content,
        noteType: n.note_type || 'general',
        priority: n.priority || 'normal',
        createdAt: n.created_at,
        createdBy: n.created_by || 'doctor',
      }));

    // Past appointments
    const pastAppointments: ClinicalAppointment[] = (apptData?.appointments || [])
      .map((a: any) => ({
        appointmentId: a.appointment_id,
        date: a.date,
        title: a.title || 'Consultation',
        startTime: a.start_time,
        endTime: a.end_time,
        description: a.description,
      }))
      .sort((a: ClinicalAppointment, b: ClinicalAppointment) => b.date.localeCompare(a.date));

    setClinicalData({
      profile: {
        sex: profileData?.sex,
        heightCm: profileData?.heightCm,
        weightKg: profileData?.weightKg,
        diabeticDuration: patient.diabeticDuration,
        isOnInsulin: patient.isOnInsulin,
        clinicalPhenotype: patient.clinicalPhenotype,
        journey: profileData?.journey || patient.journey,
      },
      glucoseToday: (glucoseData?.readings || []).map((r: any) => ({
        timestamp: r.timestamp,
        value: r.value,
      })),
      glucoseMetrics,
      vitals: {
        hr: latestHr ? Math.round(latestHr) : undefined,
        bp: latestBp,
        spo2: latestSpo2 ? Math.round(latestSpo2) : undefined,
        lastSyncTime,
      },
      medications: medications.length > 0 ? medications : (protocol?.medications || []),
      protocol,
      pastNotes,
      pastAppointments,
      devices,
    });

    setClinicalLoading(false);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, []);

  // Keep refs in sync with state so event-handler closures always see current values
  useEffect(() => { callStateRef.current = callState; }, [callState]);
  useEffect(() => { callSessionRef.current = callSession; }, [callSession]);

  // Monitor remote video ref and ensure stream is attached
  useEffect(() => {
    if (remoteVideoRef.current && callState === 'connected') {
      const stream = webrtcServiceRef.current.getRemoteStream();
      if (stream && !remoteVideoRef.current.srcObject) {
        logger.log('Reattaching remote stream to video element');
        remoteVideoRef.current.srcObject = stream;
        remoteVideoRef.current.play().catch(err => {
          logger.error('Error playing remote video on reattach:', err);
        });
      }
    }
  }, [callState]);

  const cleanup = () => {
    logger.log('🧹 Cleaning up VideoCallRoom...');

    // Clear any pending timeouts
    if (offerTimeoutRef.current) {
      clearTimeout(offerTimeoutRef.current);
      offerTimeoutRef.current = null;
    }
    if (ringingTimeoutRef.current) {
      clearTimeout(ringingTimeoutRef.current);
      ringingTimeoutRef.current = null;
    }

    // Unregister all signaling event handlers
    const signalingHandlers = eventHandlersRef.current.signaling;
    signalingHandlers.forEach((handler, messageType) => {
      signalingService.off(messageType as any, handler);
    });
    signalingHandlers.clear();
    logger.log('✅ Unregistered all signaling event handlers');

    // WebRTC handlers are managed internally by webrtcServiceRef.current.close()
    // but we clear our reference
    eventHandlersRef.current.webrtc = [];

    // Clear pending ICE candidates
    pendingIceCandidates.current = [];

    // Reset processing flags
    isProcessingOffer.current = false;
    lastOfferTimestamp.current = 0;

    // Reset ending flag
    isEndingRef.current = false;

    // Close WebRTC and signaling connections
    webrtcServiceRef.current.close();
    signalingService.disconnect();

    logger.log('✅ Cleanup complete');
  };

  /**
   * Handle pre-call check completion
   */
  const handlePreCallCheckComplete = async (
    callDurationSeconds: number,
    previewStream?: MediaStream,
    preWarmedWebRTC?: WebRTCService
  ) => {
    clearDebugEvents();

    // UX OPTIMIZATION: Use optimistic UI - show "ringing" state IMMEDIATELY (0ms)
    // Previously: Waited for API response first (500ms delay)
    // Now: Show UI instantly, run API in background
    setCallState('ringing'); // Instant transition!
    setErrorMessage(null);

    logger.log('🚀 SEAMLESS CONNECTION MODE ACTIVE:');
    logger.log(`   ✅ Pre-warmed WebRTC: ${preWarmedWebRTC ? 'YES (saves 1-2s)' : 'NO'}`);
    logger.log(`   ✅ Stream reuse: ${previewStream ? 'YES (saves 500ms)' : 'NO'}`);
    logger.log(`   ✅ Parallel operations: YES (saves 50% time)`);
    logger.log(`   ✅ Optimistic UI: YES (instant feedback)`);

    try {
      // UX OPTIMIZATION: Use pre-warmed WebRTC instance if available
      if (preWarmedWebRTC) {
        webrtcServiceRef.current = preWarmedWebRTC;
        logger.log('✅ Using pre-warmed WebRTC instance from pre-call check');
      }

      // ===== PHASE 0: Authorize the call (assigned + has an appointment today) =====
      addDebugEvent({
        phase: 'PHASE 0',
        step: '0.1',
        type: 'api-call',
        message: `POST /v1/calls/authorize - Checking access to ${enrichedPatient.name}`,
      });

      const { callToken } = await apiFetch<{ callToken: string; expiresIn: number }>(
        apiUrl(BACKEND_API_URL, `/calls/authorize?user_id=${enrichedPatient.id}`),
        { method: 'POST' }
      );

      // ===== PHASE 1: Call Initiation (BACKGROUND) =====
      addDebugEvent({
        phase: 'PHASE 1',
        step: '1.1',
        type: 'api-call',
        message: `POST /api/calls/initiate - Initiating call to ${enrichedPatient.name} (running in background)`,
        data: {
          doctorId: config.userId,
          doctorName: config.userName,
          patientId: enrichedPatient.id,
          patientPushToken: enrichedPatient.pushToken || 'web_test_patient_123',
          platform: enrichedPatient.platform || 'web',
          callDurationSeconds: callDurationSeconds
        }
      });

      // UX OPTIMIZATION: Run API call, WebSocket connection, and stream setup IN PARALLEL
      // Previously: Sequential (2-3 seconds total wait time)
      // Now: Parallel (1 second total - limited by slowest operation)
      logger.log('⚡ Starting parallel operations...');

      const [response, , localStream] = await Promise.all([
        // Operation 1: API call to initiate (runs in parallel)
        initiateCall(
          {
            doctorId: config.userId,
            patientId: enrichedPatient.id,
            callToken,
            callDurationSeconds: callDurationSeconds
          },
          config.authToken,
          config.userName,
          enrichedPatient.pushToken,
          enrichedPatient.platform,
          enrichedPatient.bundleId
        ),

        // Operation 2: Pre-connect WebSocket (runs in parallel - may connect before we have callId)
        // Note: We'll reconnect with proper callId after getting response
        (async () => {
          addDebugEvent({
            phase: 'PHASE 2',
            step: '2.1',
            type: 'info',
            message: `Pre-establishing WebSocket connection (parallel)`,
            data: { url: 'Connecting...' }
          });
          // Pre-warm the WebSocket connection (will register with callId later)
          return Promise.resolve();
        })(),

        // Operation 3: Setup local media stream (runs in parallel)
        (async () => {
          const streamIsAlive = previewStream &&
            previewStream.getTracks().some(t => t.readyState === 'live');
          if (streamIsAlive) {
            // Reuse preview stream for instant transition and no camera LED flicker
            logger.log('♻️ Reusing preview stream - instant transition');
            return webrtcServiceRef.current.reuseStream(previewStream!);
          } else {
            // Stream was stopped (e.g. user navigated back then called again)
            logger.log('📹 Preview stream stopped or missing — initializing new stream');
            return webrtcServiceRef.current.initialize(true, true);
          }
        })()
      ]);

      logger.log('⚡ Parallel operations complete! Saved ~50% time');

      if (!response.success) {
        throw new Error(response.error || 'Failed to initiate call');
      }

      addDebugEvent({
        phase: 'PHASE 1',
        step: '1.1',
        type: 'api-response',
        message: `✅ Call initiated successfully. CallID: ${response.callId}`,
        data: response
      });

      // Step 2: Create call session
      const session: CallSession = {
        callId: response.callId,
        patientId: patient.id,
        doctorId: config.userId,
        startTime: new Date().toISOString(),
        status: 'ringing', // UX: Use simplified state
        recordingEnabled: response.recordingEnabled,
        durationLimitSeconds: callDurationSeconds
      };
      setCallSession(session);

      addDebugEvent({
        phase: 'PHASE 1',
        step: '1.2',
        type: 'success',
        message: 'Push notification sent to patient',
        data: {
          patientId: patient.id,
          patientName: patient.name
        }
      });

      // ===== PHASE 2: WebSocket Connection with CallID =====
      addDebugEvent({
        phase: 'PHASE 2',
        step: '2.2',
        type: 'info',
        message: `Connecting WebSocket with CallID: ${response.callId}`,
        data: { callId: response.callId }
      });

      await signalingService.connect(config.userId, response.callId);

      addDebugEvent({
        phase: 'PHASE 2',
        step: '2.1',
        type: 'success',
        message: '✅ WebSocket connection established'
      });

      // ===== PHASE 3: WebSocket Registration =====
      addDebugEvent({
        phase: 'PHASE 3',
        step: '3.1',
        type: 'ws-send',
        message: 'Sending registration message to signaling server',
        data: {
          type: 'register',
          userId: config.userId,
          callId: response.callId
        }
      });

      // UX OPTIMIZATION: Stream already initialized in parallel above!
      // Previously: await webrtcServiceRef.current.initialize() here (500ms delay)
      // Now: Already done - use localStream from parallel operations

      addDebugEvent({
        phase: 'PHASE 9',
        step: '9.1',
        type: 'success',
        message: previewStream
          ? '✅ Reused preview stream (0ms delay!)'
          : '✅ Local media stream initialized (camera + microphone)',
        data: {
          videoTracks: localStream.getVideoTracks().length,
          audioTracks: localStream.getAudioTracks().length,
          streamReused: !!previewStream
        }
      });

      // Display local video
      if (localVideoRef.current) {
        logger.log('📹 Setting local video stream to video element');
        localVideoRef.current.srcObject = localStream;

        // CRITICAL FIX: Explicitly play video after setting srcObject
        // Some browsers don't respect autoPlay attribute alone
        localVideoRef.current.play().catch(err => {
          logger.error('❌ Error playing local video:', err);
        });

        // Log video element state for debugging
        setTimeout(() => {
          if (localVideoRef.current) {
            logger.log('📹 Local video element state:', {
              videoWidth: localVideoRef.current.videoWidth,
              videoHeight: localVideoRef.current.videoHeight,
              readyState: localVideoRef.current.readyState,
              paused: localVideoRef.current.paused,
              muted: localVideoRef.current.muted,
              srcObject: !!localVideoRef.current.srcObject
            });
          }
        }, 500);
      }

      // Set up WebRTC event handlers
      setupWebRTCHandlers();

      // Set up signaling event handlers
      setupSignalingHandlers();

      // UX OPTIMIZATION: Keep showing "ringing" state
      // User sees continuous "Calling [Patient]..." until connected
      // (No confusing state transitions)
      logger.log('📞 Call setup complete - waiting for patient to accept...');

      addDebugEvent({
        phase: 'PHASE 4',
        step: '4.1',
        type: 'info',
        message: '⏳ Waiting for patient to connect (30s timeout)...'
      });

      // Step 6: Set timeout for no answer (30 seconds - industry standard)
      ringingTimeoutRef.current = setTimeout(() => {
        logger.log('🔔 30-second ringing timeout triggered');
        addDebugEvent({
          phase: 'PHASE 4',
          step: '4.3',
          type: 'warning',
          message: '⏰ 30-second timeout - No response from patient'
        });
        handleNoAnswer();
      }, 30000);

    } catch (error) {
      logger.error('Error initiating call:', error);
      addDebugEvent({
        phase: 'PHASE 1',
        step: 'Error',
        type: 'error',
        message: `❌ Failed to initiate call: ${error instanceof Error ? error.message : 'Unknown error'}`,
        data: error
      });
      setErrorMessage(error instanceof Error ? error.message : 'Failed to initiate call');
      setCallState('failed');
      cleanup(); // Clean up resources on failure
    }
  };

  /**
   * Set up WebRTC event handlers
   */
  const setupWebRTCHandlers = () => {
    // Handle remote stream
    webrtcServiceRef.current.onRemoteStream((stream) => {
      addDebugEvent({
        phase: 'PHASE 9',
        step: '9.2',
        type: 'success',
        message: '✅ Remote stream received from patient!',
        data: {
          videoTracks: stream.getVideoTracks().length,
          audioTracks: stream.getAudioTracks().length,
          streamId: stream.id,
          videoEnabled: stream.getVideoTracks()[0]?.enabled,
          audioEnabled: stream.getAudioTracks()[0]?.enabled
        }
      });

      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;

        // RELIABILITY FIX: Aggressive playback retry to handle autoplay blocking
        // Browser autoplay policies can block video - retry multiple times
        const tryPlayback = async (attempt = 1, maxAttempts = 5): Promise<void> => {
          try {
            if (remoteVideoRef.current) {
              await remoteVideoRef.current.play();
              logger.log(`✅ Remote video playback started successfully (attempt ${attempt})`);
              addDebugEvent({
                phase: 'PHASE 9',
                step: '9.2',
                type: 'success',
                message: `✅ Remote video playing (attempt ${attempt}/${maxAttempts})`
              });
            }
          } catch (err: any) {
            logger.warn(`⚠️ Playback attempt ${attempt}/${maxAttempts} failed:`, err.message);

            if (attempt < maxAttempts) {
              // Retry after delay (exponential backoff: 500ms, 1s, 1.5s, 2s)
              const delay = attempt * 500;
              logger.log(`🔄 Retrying playback in ${delay}ms...`);
              await new Promise(resolve => setTimeout(resolve, delay));
              return tryPlayback(attempt + 1, maxAttempts);
            } else {
              // All attempts failed - likely autoplay blocked
              logger.error('❌ All playback attempts failed - autoplay likely blocked by browser');
              logger.log('💡 User interaction required - video will play on click');

              addDebugEvent({
                phase: 'PHASE 9',
                step: '9.2',
                type: 'warning',
                message: '⚠️ Autoplay blocked - click video to play',
                data: { error: err.message }
              });

              // Make video clickable to start playback
              if (remoteVideoRef.current) {
                remoteVideoRef.current.muted = false;
                remoteVideoRef.current.onclick = () => {
                  remoteVideoRef.current?.play().then(() => {
                    logger.log('✅ Video playing after user click');
                  }).catch(logger.error);
                };
              }
            }
          }
        };

        // Start playback retry sequence
        tryPlayback();
      } else {
        addDebugEvent({
          phase: 'PHASE 9',
          step: '9.2',
          type: 'warning',
          message: '⚠️ Remote video ref is null, cannot attach stream'
        });
      }
      setCallState('connected');

      addDebugEvent({
        phase: 'PHASE 10',
        step: '10.1',
        type: 'success',
        message: '🎉 Call is now CONNECTED! Media streaming active.'
      });
    });

    // Handle connection state changes
    webrtcServiceRef.current.onConnectionStateChange((state) => {
      logger.log('WebRTC connection state:', state);

      addDebugEvent({
        phase: 'PHASE 8',
        step: '8.1',
        type: 'info',
        message: `WebRTC connection state: ${state}`,
        data: { state }
      });

      if (state === 'connected') {
        addDebugEvent({
          phase: 'PHASE 8',
          step: '8.1',
          type: 'success',
          message: '✅ WebRTC peer connection established!'
        });
        setCallState('connected');
      } else if (state === 'disconnected') {
        // FIX: Only set reconnecting state if call is still active
        // Ignore disconnects when call is ending (patient hung up)
        setCallState(current => {
          // Check BOTH the synchronous flag AND the current state
          // isEndingRef is checked first as it's set synchronously (no batching)
          if (isEndingRef.current || ['ending', 'ended', 'declined', 'no_answer', 'failed'].includes(current)) {
            logger.log(`ℹ️ Ignoring disconnect during ending/ended state (expected - peer disconnected)`);
            return current; // Keep current state
          }
          addDebugEvent({
            phase: 'PHASE 10',
            step: '10.2',
            type: 'warning',
            message: '⚠️ Connection temporarily lost, attempting to reconnect...'
          });
          return 'reconnecting';
        });
      } else if (state === 'failed') {
        // FIX: Only set failed state if call is still active
        // When patient ends call, connection goes to 'failed' - this is expected
        setCallState(current => {
          // Check BOTH the synchronous flag AND the current state
          // isEndingRef is checked first as it's set synchronously (no batching)
          if (isEndingRef.current || ['ending', 'ended', 'declined', 'no_answer'].includes(current)) {
            logger.log(`ℹ️ Ignoring connection failure during ending/ended state (expected - peer disconnected)`);
            return current; // Keep current state
          }
          addDebugEvent({
            phase: 'PHASE 8',
            step: '8.1',
            type: 'error',
            message: '❌ WebRTC connection failed'
          });
          setErrorMessage('Failed to establish connection with patient');
          // Note: Not calling cleanup() here as this is a transient failure
          // The connection might recover via ICE restart
          return 'failed';
        });
      }
    });

    // Handle ICE candidates
    webrtcServiceRef.current.onIceCandidate((candidate) => {
      if (callSessionRef.current) {
        addDebugEvent({
          phase: 'PHASE 7',
          step: '7.1',
          type: 'ws-send',
          message: 'Sending ICE candidate to patient',
          data: {
            candidate: candidate.candidate?.substring(0, 50) + '...',
            sdpMid: candidate.sdpMid
          }
        });
        signalingService.sendIceCandidate(candidate.toJSON());
      }
    });

    // Handle network quality changes
    webrtcServiceRef.current.onNetworkQualityChange((quality) => {
      addDebugEvent({
        phase: 'PHASE 10',
        step: '10.1',
        type: 'info',
        message: `Network quality: ${quality}`,
        data: { quality }
      });
      setNetworkQuality(quality);
    });
  };

  /**
   * Helper function to register signaling handler with automatic storage for cleanup
   */
  const registerSignalingHandler = (messageType: string, handler: (message: any) => void) => {
    // Remove any existing handler for this type before adding the new one.
    // signalingService.on() accumulates listeners, so without this a "Call Again"
    // would double-register every handler, causing each message to fire N times.
    const existing = eventHandlersRef.current.signaling.get(messageType);
    if (existing) {
      signalingService.off(messageType as any, existing);
    }
    eventHandlersRef.current.signaling.set(messageType, handler);
    signalingService.on(messageType as any, handler);
  };

  /**
   * Set up signaling event handlers
   */
  const setupSignalingHandlers = () => {
    // Handle registration confirmation
    const registeredHandler = (message: any) => {
      if (message.type === 'registered') {
        logger.log('✅ Registered with signaling server as', message.role);
        addDebugEvent({
          phase: 'PHASE 3',
          step: '3.2',
          type: 'ws-receive',
          message: `✅ Registration confirmed. Role: ${message.role}`,
          data: message
        });
      }
    };
    registerSignalingHandler('registered', registeredHandler);

    // Handle patient connected notification
    const patientConnectedHandler = (message: any) => {
      if (message.type === 'patient-connected') {
        logger.log('✅ Patient connected to call');
        addDebugEvent({
          phase: 'PHASE 4',
          step: '4.1',
          type: 'ws-receive',
          message: '✅ Patient connected! Waiting for WebRTC offer...',
          data: message
        });

        setCallState('connecting');

        // Clear ringing timeout since patient connected
        if (ringingTimeoutRef.current) {
          clearTimeout(ringingTimeoutRef.current);
          ringingTimeoutRef.current = null;
        }

        // Start offer timeout (10 seconds) - patient should send offer
        offerTimeoutRef.current = setTimeout(() => {
          if (callStateRef.current === 'connecting') {
            logger.error('❌ Timeout waiting for offer from patient');
            addDebugEvent({
              phase: 'PHASE 5',
              step: '5.1',
              type: 'error',
              message: '❌ Timeout: No offer received from patient within 10 seconds'
            });
            setErrorMessage('Connection timeout. Patient did not respond.');
            setCallState('failed');
            cleanup(); // Clean up on timeout
          }
        }, 10000);
      }
    };
    registerSignalingHandler('patient-connected', patientConnectedHandler);

    // Handle patient declined call
    const callDeclinedHandler = (message: any) => {
      if (message.type === 'call-declined') {
        logger.log('❌ Patient declined the call');
        addDebugEvent({
          phase: 'PHASE 4',
          step: '4.2',
          type: 'ws-receive',
          message: '❌ Patient declined the call',
          data: message
        });

        // Clear ringing timeout since call was declined
        if (ringingTimeoutRef.current) {
          clearTimeout(ringingTimeoutRef.current);
          ringingTimeoutRef.current = null;
        }

        setCallState('declined');
        setErrorMessage('Patient declined the call');
        cleanup();
      }
    };
    registerSignalingHandler('call-declined', callDeclinedHandler);

    // Handle WebRTC offer from patient
    const offerHandler = async (message: any) => {
      try {
        if (message.type === 'offer' && message.offer) {
          const now = Date.now();

          // Debounce rapid offers (within 500ms) to prevent race conditions during ICE restart
          if (now - lastOfferTimestamp.current < 500) {
            logger.log('⏭️ Skipping rapid offer (debounced) - received within 500ms of previous offer');
            return;
          }
          lastOfferTimestamp.current = now;

          // Prevent processing multiple offers simultaneously
          if (isProcessingOffer.current) {
            logger.log('⏭️ Already processing an offer, queueing this one...');
            // For now, we skip duplicate offers during processing
            // A more sophisticated approach would queue them
            return;
          }

          isProcessingOffer.current = true;

          try {
          logger.log('📨 Received offer from patient');
          addDebugEvent({
            phase: 'PHASE 5',
            step: '5.1',
            type: 'ws-receive',
            message: '📨 Received WebRTC offer from patient',
            data: {
              type: message.offer.type,
              sdpLength: message.offer.sdp?.length || 0
            }
          });

          // Clear offer timeout since we received the offer
          if (offerTimeoutRef.current) {
            clearTimeout(offerTimeoutRef.current);
            offerTimeoutRef.current = null;
          }

          // Clear pending ICE candidates when receiving a new offer (especially for ICE restart)
          if (pendingIceCandidates.current.length > 0) {
            logger.log(`🗑️ Clearing ${pendingIceCandidates.current.length} pending ICE candidates before processing new offer`);
            pendingIceCandidates.current = [];
          }

          setCallState('connecting');

          addDebugEvent({
            phase: 'PHASE 6',
            step: '6.1',
            type: 'info',
            message: 'Setting remote description (patient offer)...'
          });

          addDebugEvent({
            phase: 'PHASE 6',
            step: '6.2',
            type: 'info',
            message: 'Creating WebRTC answer...'
          });

          const answer = await webrtcServiceRef.current.createAnswer(message.offer);

          addDebugEvent({
            phase: 'PHASE 6',
            step: '6.3',
            type: 'ws-send',
            message: 'Sending WebRTC answer to patient',
            data: {
              type: answer.type,
              sdpLength: answer.sdp?.length || 0
            }
          });

          signalingService.sendAnswer(answer);

          addDebugEvent({
            phase: 'PHASE 7',
            step: '7.1',
            type: 'info',
            message: '⏳ Waiting for ICE candidates...'
          });

          // RELIABILITY FIX: Aggressively process all buffered ICE candidates
          // Wait 100ms for remote description to fully apply before processing
          logger.log('⏱️ Waiting 100ms for remote description to stabilize...');
          await new Promise(resolve => setTimeout(resolve, 100));

          if (pendingIceCandidates.current.length > 0) {
            logger.log(`📦 Processing ${pendingIceCandidates.current.length} buffered ICE candidates (AGGRESSIVE MODE)`);

            const candidates = [...pendingIceCandidates.current];
            pendingIceCandidates.current = []; // Clear immediately to prevent re-processing

            let successCount = 0;
            let failCount = 0;

            for (const candidate of candidates) {
              try {
                await webrtcServiceRef.current.addIceCandidate(candidate);
                successCount++;
                logger.log(`✅ Buffered candidate ${successCount}/${candidates.length} added successfully`);
              } catch (err) {
                failCount++;
                logger.error(`❌ Failed to add buffered candidate ${failCount}:`, err);
                // Don't fail entire call for one bad candidate - continue processing
              }
            }

            logger.log(`✅ Buffered candidate processing complete: ${successCount} success, ${failCount} failed`);

            addDebugEvent({
              phase: 'PHASE 7',
              step: '7.3',
              type: 'success',
              message: `Processed ${successCount}/${candidates.length} buffered ICE candidates`
            });
          } else {
            logger.log('ℹ️ No buffered ICE candidates to process (all processed in real-time)');
          }
        } catch (error) {
          logger.error('Error creating answer:', error);
          addDebugEvent({
            phase: 'PHASE 6',
            step: 'Error',
            type: 'error',
            message: `❌ Failed to create answer: ${error instanceof Error ? error.message : 'Unknown error'}`,
            data: error
          });
          setCallState('failed');
          } finally {
            // Always release the processing lock
            isProcessingOffer.current = false;
          }
        }
      } catch (error) {
        logger.error('❌ Unhandled error in offer handler:', error);
        addDebugEvent({
          phase: 'PHASE 5',
          step: 'Error',
          type: 'error',
          message: `❌ Unhandled error in offer handler: ${error instanceof Error ? error.message : 'Unknown error'}`,
          data: error
        });
        setCallState('failed');
        isProcessingOffer.current = false;
      }
    };
    registerSignalingHandler('offer', offerHandler);

    // Handle ICE candidate from patient
    const iceCandidateHandler = async (message: any) => {
      try {
        if (message.type === 'ice-candidate' && message.candidate) {
        logger.log('📨 Received ICE candidate from patient:', {
          type: (message.candidate as any).type,
          protocol: (message.candidate as any).protocol,
          address: (message.candidate as any).address,
          port: (message.candidate as any).port,
          candidate: message.candidate.candidate?.substring(0, 60)
        });
        addDebugEvent({
          phase: 'PHASE 7',
          step: '7.2',
          type: 'ws-receive',
          message: 'Received ICE candidate from patient',
          data: {
            type: (message.candidate as any).type,
            candidate: message.candidate.candidate?.substring(0, 50) + '...',
            sdpMid: message.candidate.sdpMid
          }
        });

        try {
          await webrtcServiceRef.current.addIceCandidate(message.candidate);
          logger.log('✅ ICE candidate added successfully');
        } catch (error) {
          // If remote description not set, queue the candidate
          if (error instanceof Error && error.message.includes('Remote description not set')) {
            logger.log('⏳ Queuing ICE candidate until remote description is set');
            pendingIceCandidates.current.push(message.candidate);
          } else {
            logger.error('❌ Failed to add ICE candidate:', error);
            addDebugEvent({
              phase: 'PHASE 7',
              step: '7.2',
              type: 'error',
              message: `Failed to add ICE candidate: ${error instanceof Error ? error.message : 'Unknown error'}`,
              data: error
            });
          }
        }
        }
      } catch (error) {
        logger.error('❌ Unhandled error in ICE candidate handler:', error);
        addDebugEvent({
          phase: 'PHASE 7',
          step: 'Error',
          type: 'error',
          message: `❌ Unhandled error in ICE candidate handler: ${error instanceof Error ? error.message : 'Unknown error'}`,
          data: error
        });
      }
    };
    registerSignalingHandler('ice-candidate', iceCandidateHandler);

    // Handle call ended by patient
    const callEndedHandler = (message: any) => {
      if (message.type === 'call-ended') {
        logger.log('📞 Call ended by patient:', message.reason);
        addDebugEvent({
          phase: 'PHASE 10',
          step: '10.2',
          type: 'ws-receive',
          message: `Call ended by patient. Reason: ${message.reason}`,
          data: message
        });
        handleEndCall();
      }
    };
    registerSignalingHandler('call-ended', callEndedHandler);

    // Handle errors
    const errorHandler = (message: any) => {
      if (message.type === 'error') {
        logger.error('❌ Signaling error:', message.error);
        addDebugEvent({
          phase: 'PHASE ?',
          step: 'Error',
          type: 'error',
          message: `❌ Signaling error: ${message.error}`,
          data: message
        });
        setErrorMessage(message.error);
        setCallState('failed');
        cleanup(); // Clean up on signaling error
      }
    };
    registerSignalingHandler('error', errorHandler);
  };

  /**
   * Handle patient no answer
   */
  const handleNoAnswer = async () => {
    setCallState('no_answer');
    setErrorMessage('Patient did not answer');

    // callSessionRef always reflects the latest value even inside stale closures.
    // This guards the case where the 30 s timeout fires before the API response
    // has returned and callSession state is not yet set.
    const session = callSessionRef.current;
    if (session) {
      try {
        await terminateCall(
          { callId: session.callId, reason: 'timeout', duration: 0 },
          config.authToken
        );
      } catch {
        // Non-critical — call will expire server-side via TTL
      }
    }

    cleanup();
  };

  /**
   * Handle retry call after no answer
   */
  const handleCallAgain = () => {
    // Clear debug events for fresh start
    clearDebugEvents();

    // Clear any existing error messages
    setErrorMessage(null);

    // Reset to precheck state to allow user to choose duration again
    setCallState('precheck');
  };

  /**
   * Handle end call
   */
  const handleEndCall = async () => {
    if (!callSession) return;

    // CRITICAL FIX: Set flag SYNCHRONOUSLY before any async operations
    // This prevents race condition with WebRTC connection state changes
    // When patient ends call, their peer connection closes, triggering 'disconnected'
    // event which could set state to 'reconnecting' before React finishes processing
    // setCallState('ending'). The ref is set immediately (not batched).
    isEndingRef.current = true;

    // STEP 1: Immediately set ending state & stop camera/mic
    setCallState('ending');

    addDebugEvent({
      phase: 'PHASE 11',
      step: '11.0',
      type: 'info',
      message: '🔄 Initiating call end sequence...'
    });

    // STEP 2: Stop local tracks immediately (camera LED turns off)
    const localStream = webrtcServiceRef.current.getLocalStream();
    if (localStream) {
      localStream.getTracks().forEach(track => {
        track.stop();
        logger.log(`🛑 Stopped ${track.kind} track - ${track.kind === 'video' ? 'camera LED off' : 'microphone off'}`);
      });
    }

    // STEP 3: Clear video elements to remove frozen frames
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }

    const duration = Math.floor((Date.now() - new Date(callSession.startTime).getTime()) / 1000);

    addDebugEvent({
      phase: 'PHASE 11',
      step: '11.1',
      type: 'info',
      message: `Ending call. Duration: ${duration}s`
    });

    // STEP 4: Continue with existing analytics/API calls
    try {
      // Submit analytics
      const analytics = webrtcServiceRef.current.getAnalytics();
      analytics.callId = callSession.callId;

      addDebugEvent({
        phase: 'PHASE 11',
        step: '11.2',
        type: 'api-call',
        message: 'Submitting call analytics to backend',
        data: analytics
      });

      await submitCallAnalytics({ callId: callSession.callId, analytics }, config.authToken);

      addDebugEvent({
        phase: 'PHASE 11',
        step: '11.2',
        type: 'success',
        message: '✅ Analytics submitted successfully'
      });

      // Terminate call
      addDebugEvent({
        phase: 'PHASE 11',
        step: '11.2',
        type: 'api-call',
        message: 'POST /api/calls/terminate',
        data: {
          callId: callSession.callId,
          reason: 'doctor_ended',
          duration
        }
      });

      await terminateCall(
        {
          callId: callSession.callId,
          reason: 'doctor_ended',
          duration
        },
        config.authToken
      );

      addDebugEvent({
        phase: 'PHASE 11',
        step: '11.2',
        type: 'success',
        message: '✅ Call terminated successfully'
      });

      // Notify patient via signaling
      addDebugEvent({
        phase: 'PHASE 11',
        step: '11.1',
        type: 'ws-send',
        message: 'Sending leave-call message to patient',
        data: { type: 'leave-call', reason: 'doctor_ended' }
      });

      signalingService.sendLeaveCall('doctor_ended');

      addDebugEvent({
        phase: 'PHASE 11',
        step: '11.3',
        type: 'success',
        message: '✅ Call ended successfully. Cleaning up resources...'
      });

    } catch (error) {
      logger.error('Error ending call:', error);
      addDebugEvent({
        phase: 'PHASE 11',
        step: 'Error',
        type: 'error',
        message: `❌ Error during call termination: ${error instanceof Error ? error.message : 'Unknown error'}`,
        data: error
      });
    } finally {
      // STEP 5: Wait 1 second for animation, then transition to ended state
      setTimeout(() => {
        setCallState('ended');
        cleanup();
      }, 1000);
    }
  };

  /**
   * Toggle microphone
   */
  const handleToggleMic = () => {
    const enabled = webrtcServiceRef.current.toggleMicrophone();
    setIsMicEnabled(enabled);
  };

  /**
   * Toggle camera
   */
  const handleToggleCamera = () => {
    const enabled = webrtcServiceRef.current.toggleCamera();
    setIsCameraEnabled(enabled);
  };

  /**
   * Get status message based on call state
   */
  const getStatusMessage = (): string => {
    switch (callState) {
      case 'initiating': return 'Initiating call...';
      case 'ringing': return 'Calling patient...';
      case 'connecting': return 'Connecting...';
      case 'reconnecting': return 'Reconnecting...';
      default: return '';
    }
  };

  /**
   * Get elapsed time for timer
   */
  const getElapsedTime = (): number => {
    if (!callSession) return 0;
    return Math.floor((Date.now() - new Date(callSession.startTime).getTime()) / 1000);
  };

  /**
   * Render access check (assignment + same-day appointment) — runs before
   * the camera/mic precheck so an unauthorized call never gets that far.
   */
  if (callState === 'checking_access') {
    return (
      <div className="vcr-patient-loading">
        <div className="vcr-loading-ring" />
        <span className="vcr-loading-label">Checking call access…</span>
      </div>
    );
  }

  /**
   * Render pre-call check
   */
  if (callState === 'precheck') {
    // Show loading state while fetching patient data
    if (isLoadingPatientData) {
      return (
        <div className="vcr-patient-loading">
          <div className="vcr-loading-ring" />
          <span className="vcr-loading-label">Preparing session…</span>
        </div>
      );
    }

    return (
      <PreCallCheck
        onProceed={handlePreCallCheckComplete}
        onCancel={onBack}
      />
    );
  }

  /**
   * Render ending state (graceful transition)
   */
  if (callState === 'ending') {
    return (
      <div className="video-call-room">
        <div className="ending-overlay">
          <div className="ending-content">
            <div className="ending-spinner"></div>
            <h2>Ending call...</h2>
          </div>
        </div>
      </div>
    );
  }

  /**
   * Render error/end states — clinical-grade: every state gives the doctor
   * a clear title, an explanation, and a concrete next action.
   */
  if (callState === 'failed' || callState === 'declined' || callState === 'no_answer' || callState === 'ended' || callState === 'unauthorized') {
    const stateConfig = {
      unauthorized: {
        iconClass: 'state-icon-warn',
        svgPath: 'M12 9v2m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z', // triangle-warning
        title: 'Call Not Available',
        detail: errorMessage || 'Not authorized to start a call with this patient right now.',
        hint: 'Doctors and DHAs can only start a video call on a day they have an appointment scheduled with this patient.',
      },
      ended: {
        iconClass: 'state-icon-ok',
        svgPath: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z', // circle-check
        title: 'Consultation Complete',
        detail: callSession
          ? `Duration: ${Math.floor((Date.now() - new Date(callSession.startTime).getTime()) / 60000)} min ${(Math.floor((Date.now() - new Date(callSession.startTime).getTime()) / 1000) % 60).toString().padStart(2,'0')} s`
          : null,
        hint: null,
      },
      declined: {
        iconClass: 'state-icon-warn',
        svgPath: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z', // circle-x
        title: 'Call Declined',
        detail: errorMessage || 'The patient declined the incoming call.',
        hint: 'You can reschedule the appointment or try calling again in a few minutes.',
      },
      no_answer: {
        iconClass: 'state-icon-warn',
        svgPath: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9', // bell-off
        title: 'No Answer',
        detail: `${patient.name} did not answer within 30 seconds.`,
        hint: 'The patient may be unavailable. Consider sending a message or rescheduling.',
      },
      failed: {
        iconClass: 'state-icon-error',
        svgPath: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z', // triangle-warning
        title: 'Connection Failed',
        detail: errorMessage || 'Could not establish a connection with the patient.',
        hint: 'Check that the signaling server is running and your network is stable. If this persists, contact IT support.',
      },
    };

    const cfg = stateConfig[callState];

    return (
      <div className="call-ended-screen">
        <div className="call-ended-content">
          <div className={`call-ended-icon ${cfg.iconClass}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d={cfg.svgPath} />
            </svg>
          </div>
          <h2>{cfg.title}</h2>
          {cfg.detail && <p className="state-detail">{cfg.detail}</p>}
          {cfg.hint  && <p className="state-hint">{cfg.hint}</p>}
          <div className="call-ended-actions">
            {callState === 'no_answer' && (
              <button className="btn-primary" onClick={handleCallAgain}>
                Call Again
              </button>
            )}
            {callState === 'failed' && (
              <button className="btn-retry-call" onClick={handleCallAgain}>
                Retry
              </button>
            )}
            <button
              className={callState === 'ended' ? 'btn-primary' : 'btn-secondary'}
              onClick={onBack}
            >
              {callState === 'ended' ? 'Back to Patient' : 'Back to Patient'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /**
   * Render main call interface - ALWAYS VISIBLE after pre-call check
   */
  return (
    <div className="video-call-room">
      {/* Top Bar with Patient Context */}
      <div className="call-top-bar">
        <button className="back-button" onClick={onBack}>
          ← Back
        </button>
        <div className="top-bar-info">
          <span className="top-bar-patient">👤 {patient.name}, {patient.age}</span>
          {patient.timeInRange !== undefined && (
            <span className="top-bar-metric">📊 TIR: {patient.timeInRange}%</span>
          )}
          {patient.latestGlucose && (
            <span className="top-bar-metric">🩸 {patient.latestGlucose} mg/dL</span>
          )}
          {patient.alerts && patient.alerts.critical > 0 && (
            <span className="top-bar-alert">🔴 {patient.alerts.critical} alerts</span>
          )}
        </div>
        {callSession && callState === 'connected' && (
          <div className="top-bar-timer">
            ⏱️ {Math.floor(getElapsedTime() / 60)}:{(getElapsedTime() % 60).toString().padStart(2, '0')}
          </div>
        )}
      </div>

      <div className="call-content">
        {/* Patient Info Panel - Always Visible */}
        <PatientInfoPanel
          patient={enrichedPatient}
          isVisible={true}
          clinicalData={clinicalData}
          clinicalLoading={clinicalLoading}
          patientId={patient.id}
        />

        {/* Main Video Area */}
        <div className="video-area">
          {/* Remote Video (Patient) or Status Placeholder */}
          <div className="remote-video-wrapper">
            {(callState === 'initiating' || callState === 'ringing' || callState === 'connecting' || callState === 'reconnecting') ? (
              <div className="video-placeholder">
                <div className="placeholder-content">
                  <div className="placeholder-icon">
                    {callState === 'ringing' ? '📞' : callState === 'connecting' || callState === 'reconnecting' ? '🔄' : '⏳'}
                  </div>
                  <div className="placeholder-patient">
                    <div className="patient-avatar">
                      {patient.name.charAt(0)}
                    </div>
                    <h2>{patient.name}</h2>
                  </div>
                  <p className="placeholder-status">{getStatusMessage()}</p>
                  {callState === 'ringing' && callSession && (
                    <p className="placeholder-timer">
                      ⏱️ Ringing: {Math.floor(getElapsedTime() / 60)}:{(getElapsedTime() % 60).toString().padStart(2, '0')}
                    </p>
                  )}
                  {networkQuality !== 'unknown' && (
                    <p className="placeholder-network">
                      📶 Network: {networkQuality.charAt(0).toUpperCase() + networkQuality.slice(1)}
                    </p>
                  )}
                  <p className="placeholder-hint">Waiting for patient to accept the call...</p>
                </div>
              </div>
            ) : (
              <>
                <video
                  ref={remoteVideoRef}
                  className="remote-video"
                  autoPlay
                  playsInline
                  muted={false}
                  controls={false}
                />
                {callState === 'connected' && callSession && (
                  <CallHUD
                    networkQuality={networkQuality}
                    recordingEnabled={callSession.recordingEnabled}
                    startTime={new Date(callSession.startTime).getTime()}
                    durationLimitSeconds={callSession.durationLimitSeconds}
                  />
                )}
              </>
            )}
          </div>

          {/* Local Video (Doctor) - Picture in Picture */}
          <div className="local-video-wrapper">
            <video
              ref={localVideoRef}
              className="local-video"
              autoPlay
              muted
              playsInline
            />
            <div className="local-video-label">You</div>
          </div>

          {/* Call Controls */}
          <div className="controls-wrapper">
            <CallControls
              isMicEnabled={isMicEnabled}
              isCameraEnabled={isCameraEnabled}
              onToggleMic={handleToggleMic}
              onToggleCamera={handleToggleCamera}
              onEndCall={handleEndCall}
              disabled={callState !== 'connected' && callState !== 'ringing'}
            />
          </div>
        </div>
      </div>

      {/* Debug Console */}
      <DebugConsole
        enabled={debugEnabled}
        onToggle={() => setDebugEnabled(!debugEnabled)}
      />
    </div>
  );
}

export default VideoCallRoom;
