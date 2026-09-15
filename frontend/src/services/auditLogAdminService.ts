import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export interface AuditLogEntry {
  id: number;
  occurredAt: string;
  actor: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
}

export interface AuditLogListResponse {
  entries: AuditLogEntry[];
  total: number;
}

export async function listAuditLog(limit = 50, offset = 0, action?: string): Promise<AuditLogListResponse> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (action) params.set('action', action);
  return apiFetch<AuditLogListResponse>(apiUrl(BACKEND_API_URL, `/admin/audit-log?${params.toString()}`));
}
