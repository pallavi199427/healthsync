import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export type CheckStatus = 'ok' | 'degraded' | 'down';

export interface SystemCheck {
  status: CheckStatus;
  message: string;
  latency_ms?: number;
  details?: Record<string, unknown>;
}

export interface SystemStatusReport {
  status: CheckStatus;
  timestamp: string;
  checks: Record<string, SystemCheck>;
}

export async function getSystemStatus(): Promise<SystemStatusReport> {
  return apiFetch<SystemStatusReport>(apiUrl(BACKEND_API_URL, '/admin/system-status'));
}
