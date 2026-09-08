import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export type StaffRole = 'doctor' | 'health_coach' | 'dha_admin' | 'program_admin' | 'technical_admin';

export interface StaffItem {
  id: number;
  email: string;
  full_name: string | null;
  role: StaffRole;
  is_active: boolean;
  created_at: string;
}

interface StaffListResponse {
  staff: StaffItem[];
}

interface StaffMutationResponse {
  ok: boolean;
  staff: StaffItem;
}

interface ResetPasswordResponse {
  staff_id: number;
  temporary_password: string;
  message: string;
}

export async function listStaff(): Promise<StaffItem[]> {
  const data = await apiFetch<StaffListResponse>(apiUrl(BACKEND_API_URL, '/staff'));
  return data.staff;
}

export async function listPendingStaff(): Promise<StaffItem[]> {
  const data = await apiFetch<StaffListResponse>(apiUrl(BACKEND_API_URL, '/staff/pending'));
  return data.staff;
}

export async function setStaffActive(staffId: number, isActive: boolean): Promise<StaffItem> {
  const data = await apiFetch<StaffMutationResponse>(apiUrl(BACKEND_API_URL, `/staff/${staffId}/status`), {
    method: 'PATCH',
    body: JSON.stringify({ is_active: isActive }),
  });
  return data.staff;
}

export async function setStaffRole(staffId: number, role: StaffRole): Promise<StaffItem> {
  const data = await apiFetch<StaffMutationResponse>(apiUrl(BACKEND_API_URL, `/staff/${staffId}/role`), {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
  return data.staff;
}

export async function resetStaffPassword(staffId: number): Promise<ResetPasswordResponse> {
  return apiFetch<ResetPasswordResponse>(apiUrl(BACKEND_API_URL, `/staff/${staffId}/reset-password`), {
    method: 'POST',
  });
}
