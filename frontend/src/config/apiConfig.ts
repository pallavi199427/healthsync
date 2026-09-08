/**
 * Dynamic API Configuration
 *
 * Automatically detects the correct backend URLs based on where the frontend is accessed from.
 * This eliminates the need to hardcode IP addresses or update configs when the server IP changes.
 *
 * How it works:
 * - Detects current hostname from browser (window.location.hostname)
 * - Constructs backend URLs using the same hostname with the backend port
 * - Falls back to environment variables if set (for override capability)
 *
 * All API services (health, patient, protocol) are consolidated into a single
 * FastAPI backend on port 8000. Only WebRTC signaling remains separate.
 * Frontend is served via nginx on port 80 (production) or Vite dev server.
 */

import { logger } from '../utils/logger';

/**
 * Get the base URL (protocol + hostname) from the browser
 */
const getBaseUrl = (): string => {
  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}`;
  }
  return 'http://localhost';
};

/**
 * Port configuration
 */
const PORTS = {
  SIGNALING: 8080,  // WebRTC Signaling server (video call management)
} as const;

/**
 * API Configuration
 *
 * In production, nginx on port 80 serves the frontend and reverse-proxies
 * all /v1/*, /api/*, /protocol/*, /compute_now, /score requests to FastAPI.
 * So the API base URL is the same origin (no port needed).
 *
 * Priority order:
 * 1. Environment variable (VITE_*_URL) if set
 * 2. Same origin (nginx proxies to FastAPI backend)
 */
export const API_CONFIG = {
  /**
   * Backend/Health API URL
   * In production: same origin (nginx proxies /v1/*, /api/*, etc. to FastAPI)
   * In dev: can override via VITE_BACKEND_API_URL to point to FastAPI directly
   */
  BACKEND_API_URL: import.meta.env.VITE_BACKEND_API_URL || `${getBaseUrl()}`,

  /**
   * Health Metrics API URL (same as BACKEND_API_URL)
   * Kept separate for backward compatibility
   */
  HEALTH_API_URL: import.meta.env.VITE_HEALTH_API_URL || `${getBaseUrl()}`,

  /**
   * Patient API URL (same origin, proxied by nginx)
   * Handles: patient list, patient info, reports, protocols, notes, daily checks
   */
  PATIENT_API_URL: import.meta.env.VITE_PATIENT_API_URL || `${getBaseUrl()}`,

  /**
   * Signaling API URL (WebRTC Signaling Server on port 8080)
   * Handles: video call initiation, termination, WebRTC signaling
   * Note: Endpoints are under /api prefix (e.g., /api/calls/initiate)
   */
  SIGNALING_API_URL: import.meta.env.VITE_SIGNALING_API_URL || `${getBaseUrl()}:${PORTS.SIGNALING}/api`,
} as const;

/**
 * Log the configuration on app load for debugging
 * Only in development mode to avoid exposing URLs in production console
 */
if (import.meta.env.DEV) {
  logger.log('🔧 API Configuration Initialized:');
  logger.log('  - Backend API:', API_CONFIG.BACKEND_API_URL);
  logger.log('  - Health API:', API_CONFIG.HEALTH_API_URL);
  logger.log('  - Patient API:', API_CONFIG.PATIENT_API_URL);
  logger.log('  - Signaling API:', API_CONFIG.SIGNALING_API_URL);

  // Show if using environment variables or auto-detection
  if (import.meta.env.VITE_BACKEND_API_URL) {
    logger.log('  ✓ Using VITE_BACKEND_API_URL from environment');
  } else {
    logger.log('  ✓ Auto-detected from window.location');
  }
}

/**
 * Export individual URLs for convenience
 */
export const BACKEND_API_URL = API_CONFIG.BACKEND_API_URL;
export const HEALTH_API_URL = API_CONFIG.HEALTH_API_URL;
export const PATIENT_API_URL = API_CONFIG.PATIENT_API_URL;
export const SIGNALING_API_URL = API_CONFIG.SIGNALING_API_URL;

/**
 * API version prefix — change here to upgrade all endpoints at once.
 * Override via VITE_API_VERSION env var (e.g. "v2").
 */
export const API_VERSION = import.meta.env.VITE_API_VERSION || 'v1';

/**
 * Helper: prepend the versioned base to a path.
 * Usage: apiUrl(BACKEND_API_URL, '/dashboard/patients')
 *   → 'http://host/v1/dashboard/patients'
 */
export function apiUrl(base: string, path: string): string {
  const normalizedBase = base.replace(/\/$/, '');
  const normalizedVersion = API_VERSION.replace(/^\/+|\/+$/g, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}/${normalizedVersion}${normalizedPath}`;
}

/**
 * Export ports for reference
 */
export const API_PORTS = PORTS;
