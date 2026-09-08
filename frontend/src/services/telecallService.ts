// Telecall API Service - Backend integration for call lifecycle management

import {
  InitiateCallRequest,
  InitiateCallResponse,
  TerminateCallRequest,
  SubmitAnalyticsRequest,
  PreCallCheckResult,
  NetworkQuality
} from '../types/telecall';
import { SIGNALING_API_URL, BACKEND_API_URL } from '../config/apiConfig';
import { apiFetch, ApiCallError } from './apiClient';
import { logger } from '../utils/logger';

// Use signaling server API (port 8080) for call management
// The /calls/* endpoints are on the WebRTC signaling server, not the FastAPI backend
const API_BASE_URL = SIGNALING_API_URL;

/**
 * Initiates a video call session with a patient
 */
export async function initiateCall(
  request: InitiateCallRequest,
  authToken: string,
  doctorName: string,
  patientPushToken?: string,
  patientPlatform?: 'web' | 'ios' | 'android',
  patientBundleId?: string
): Promise<InitiateCallResponse> {
  if (!navigator.onLine) {
    throw new Error('No network connection. Please check your internet and try again.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const data = await apiFetch<InitiateCallResponse>(`${API_BASE_URL}/calls/initiate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        doctorId: request.doctorId,
        patientId: request.patientId,
        callToken: request.callToken,
        patientPushToken: patientPushToken || 'web_test_patient_123',
        platform: patientPlatform || 'web',
        doctorName: doctorName,
        ...(patientBundleId && { bundleId: patientBundleId }),
        ...(request.appointmentId && { appointmentId: request.appointmentId }),
        ...(request.callDurationSeconds && { callDurationSeconds: request.callDurationSeconds }),
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!data.callId) throw new Error('Invalid server response: missing call ID');
    return data;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Request timeout. Please check your connection and try again.');
    }
    if (error instanceof ApiCallError) {
      const statusMessages: Record<number, string> = {
        400: 'Invalid call request. Please check patient ID and try again.',
        401: 'Authentication required. Please log in again.',
        404: 'Patient not found. Please verify patient ID.',
        409: 'Patient is currently in another call. Please try again later.',
        500: 'Server error. Please contact support if this persists.',
      };
      throw new Error(statusMessages[error.statusCode] ?? error.message);
    }
    throw error;
  }
}

/**
 * Terminates an active call session
 */
export async function terminateCall(
  request: TerminateCallRequest,
  authToken: string
): Promise<{ success: boolean }> {
  if (!navigator.onLine) {
    logger.warn('No network connection - call termination may not be recorded on server');
    return { success: false };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const data = await apiFetch<{ success: boolean }>(`${API_BASE_URL}/calls/terminate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ callId: request.callId, reason: request.reason, duration: request.duration }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return data;
  } catch (error) {
    clearTimeout(timeoutId);
    logger.error('Error terminating call:', error);
    if (error instanceof Error && error.name === 'AbortError') {
      logger.warn('Request timeout during call termination');
      return { success: false };
    }
    throw error;
  }
}

/**
 * Submits call quality analytics to the backend
 */
export async function submitCallAnalytics(
  request: SubmitAnalyticsRequest,
  authToken: string
): Promise<{ success: boolean }> {
  try {
    return await apiFetch<{ success: boolean }>(`${API_BASE_URL}/calls/analytics`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ callId: request.callId, analytics: request.analytics }),
    });
  } catch (error) {
    logger.error('Error submitting analytics:', error);
    return { success: false };
  }
}

/**
 * Performs pre-call check: camera, microphone, and network quality.
 * Accepts an already-open stream so the component's preview stream is not
 * interrupted by a second getUserMedia call.
 */
export async function performPreCallCheck(existingStream?: MediaStream): Promise<PreCallCheckResult> {
  const result: PreCallCheckResult = {
    camera: { available: false },
    microphone: { available: false },
    network: { quality: 'unknown' },
    permissions: {
      camera: 'prompt' as PermissionState,
      microphone: 'prompt' as PermissionState
    }
  };

  try {
    // Check permissions first
    if (navigator.permissions) {
      try {
        const cameraPermission = await navigator.permissions.query({ name: 'camera' as PermissionName });
        const micPermission = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        result.permissions.camera = cameraPermission.state;
        result.permissions.microphone = micPermission.state;
      } catch (e) {
        // Some browsers don't support permissions query for camera/mic
        logger.warn('Permissions API not fully supported:', e);
      }
    }

    // Reuse existing stream if provided, otherwise open a new one.
    let ownedStream = false;
    let stream = existingStream ?? null;
    if (!stream) {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      ownedStream = true;
    }

    // Get device info — labels are only populated after getUserMedia succeeds
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevice = devices.find(d => d.kind === 'videoinput');
    const audioDevice = devices.find(d => d.kind === 'audioinput');

    result.camera = {
      available: true,
      deviceId: videoDevice?.deviceId,
      deviceLabel: videoDevice?.label
    };

    result.microphone = {
      available: true,
      deviceId: audioDevice?.deviceId,
      deviceLabel: audioDevice?.label
    };

    // Only stop tracks we opened ourselves; leave the caller's stream alone.
    if (ownedStream) {
      stream.getTracks().forEach(track => track.stop());
    }

  } catch (error) {
    if (error instanceof Error) {
      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        result.camera.error = 'Camera permission denied';
        result.microphone.error = 'Microphone permission denied';
      } else if (error.name === 'NotFoundError') {
        result.camera.error = 'No camera found';
        result.microphone.error = 'No microphone found';
      } else {
        result.camera.error = error.message;
        result.microphone.error = error.message;
      }
    }
  }

  // Test network quality
  try {
    result.network = await testNetworkQuality();
  } catch (error) {
    result.network.error = error instanceof Error ? error.message : 'Network test failed';
  }

  return result;
}

/**
 * Tests network quality by averaging 3 pings to the backend health endpoint.
 * Uses the median to discard outliers caused by TCP slow-start or a single
 * delayed response, which previously caused fast networks to show as POOR.
 */
async function testNetworkQuality(): Promise<{ quality: NetworkQuality; latency?: number; error?: string }> {
  const PING_COUNT = 3;
  const samples: number[] = [];

  for (let i = 0; i < PING_COUNT; i++) {
    try {
      const t0 = performance.now();
      await apiFetch<unknown>(`${BACKEND_API_URL}/healthz`, { cache: 'no-cache' });
      samples.push(performance.now() - t0);
    } catch {
      // server unreachable — stop collecting, network quality is indeterminate
      break;
    }
    // brief gap between pings so TCP connections don't overlap
    if (i < PING_COUNT - 1) await new Promise(r => setTimeout(r, 150));
  }

  if (samples.length === 0) {
    // Could not reach signaling server — report unknown, not poor.
    // A fast local network should not be penalised for a server being offline.
    return { quality: 'unknown', error: 'Could not reach signaling server' };
  }

  // Use median to ignore outliers
  samples.sort((a, b) => a - b);
  const latency = samples[Math.floor(samples.length / 2)];

  let quality: NetworkQuality;
  if (latency < 100) {
    quality = 'excellent';
  } else if (latency < 200) {
    quality = 'good';
  } else if (latency < 400) {
    quality = 'fair';
  } else {
    quality = 'poor';
  }

  return { quality, latency };
}

/**
 * Gets available media devices (cameras and microphones)
 */
export async function getMediaDevices(): Promise<{
  cameras: MediaDeviceInfo[];
  microphones: MediaDeviceInfo[];
}> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      cameras: devices.filter(d => d.kind === 'videoinput'),
      microphones: devices.filter(d => d.kind === 'audioinput')
    };
  } catch (error) {
    logger.error('Error getting media devices:', error);
    return { cameras: [], microphones: [] };
  }
}
