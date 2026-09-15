import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export type ClinicalAlertSeverity = 'info' | 'warning' | 'urgent' | 'emergency';
export type ClinicalAlertStatus = 'active' | 'acknowledged' | 'resolved' | 'dismissed';
export type ClinicalProblemSeverity = 'info' | 'warning' | 'urgent' | 'critical';

export interface ClinicalAlert {
  id: number;
  userId: number;
  alertType: string;
  severity: ClinicalAlertSeverity;
  title: string;
  message: string;
  evidenceJson: Record<string, unknown>;
  evidenceFingerprint: string;
  status: ClinicalAlertStatus;
  assignedTo?: string | null;
  triggeredAt: string;
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
  updatedAt: string;
}

export interface ClinicalProblem {
  id: number;
  userId: number;
  problemKey: string;
  problemName: string;
  status: 'suspected' | 'active' | 'resolved' | 'ruled_out';
  severity: ClinicalProblemSeverity;
  source: 'report' | 'questionnaire' | 'cgm' | 'doctor' | 'system';
  evidenceJson: Record<string, unknown>;
  reviewStatus: 'pending' | 'accepted' | 'dismissed';
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicalExtractionResult {
  userId: number;
  problemsCreated: number;
  problemsUpdated: number;
  alertsCreated: number;
  alertsUpdated: number;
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
