import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export type ClinicalAlertSeverity = 'info' | 'warning' | 'urgent' | 'emergency';
export type ClinicalAlertStatus = 'active' | 'acknowledged' | 'resolved' | 'dismissed';
export type ClinicalProblemSeverity = 'info' | 'warning' | 'urgent' | 'critical';

export interface ClinicalAlert {
  id: number;
  user_id: number;
  alert_type: string;
  severity: ClinicalAlertSeverity;
  title: string;
  message: string;
  evidence_json: Record<string, unknown>;
  evidence_fingerprint: string;
  status: ClinicalAlertStatus;
  assigned_to?: string | null;
  triggered_at: string;
  acknowledged_at?: string | null;
  resolved_at?: string | null;
  updated_at: string;
}

export interface ClinicalProblem {
  id: number;
  user_id: number;
  problem_key: string;
  problem_name: string;
  status: 'suspected' | 'active' | 'resolved' | 'ruled_out';
  severity: ClinicalProblemSeverity;
  source: 'report' | 'questionnaire' | 'cgm' | 'doctor' | 'system';
  evidence_json: Record<string, unknown>;
  review_status: 'pending' | 'accepted' | 'dismissed';
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClinicalExtractionResult {
  user_id: number;
  problems_created: number;
  problems_updated: number;
  alerts_created: number;
  alerts_updated: number;
  problems: ClinicalProblem[];
  alerts: ClinicalAlert[];
}

export function fetchClinicalAlerts(userId: string): Promise<ClinicalAlert[]> {
  return apiFetch<ClinicalAlert[]>(apiUrl(API_CONFIG.BACKEND_API_URL, `/clinical/users/${userId}/alerts`));
}

export function fetchClinicalProblems(userId: string): Promise<ClinicalProblem[]> {
  return apiFetch<ClinicalProblem[]>(apiUrl(API_CONFIG.BACKEND_API_URL, `/clinical/users/${userId}/problems`));
}

export function extractClinicalSignals(userId: string): Promise<ClinicalExtractionResult> {
  return apiFetch<ClinicalExtractionResult>(
    apiUrl(API_CONFIG.BACKEND_API_URL, `/clinical/users/${userId}/extract`),
    { method: 'POST' }
  );
}

export function updateClinicalAlert(
  alertId: number,
  action: 'acknowledge' | 'resolve' | 'dismiss' | 'assign',
  reviewedBy: string,
  assignedTo?: string
): Promise<ClinicalAlert> {
  return apiFetch<ClinicalAlert>(
    apiUrl(API_CONFIG.BACKEND_API_URL, `/clinical/alerts/${alertId}`),
    {
      method: 'PATCH',
      body: JSON.stringify({ action, reviewed_by: reviewedBy, assigned_to: assignedTo }),
    }
  );
}

export function updateClinicalProblem(
  problemId: number,
  action: 'accept' | 'dismiss' | 'resolve' | 'rule_out',
  reviewedBy: string
): Promise<ClinicalProblem> {
  return apiFetch<ClinicalProblem>(
    apiUrl(API_CONFIG.BACKEND_API_URL, `/clinical/problems/${problemId}`),
    {
      method: 'PATCH',
      body: JSON.stringify({ action, reviewed_by: reviewedBy }),
    }
  );
}
