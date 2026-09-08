import { DashboardConfig } from '../types';
import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

interface AuthResponse {
  token: string;
  staff_id: number;
  full_name: string;
  email: string;
  role: 'health_coach' | 'doctor' | 'dha_admin' | 'program_admin' | 'technical_admin';
}

// Signup never returns a login token — the account still needs email
// verification and/or program-admin approval before it can log in.
export interface SignupResponse {
  ok: boolean;
  staff_id: number;
  status: 'pending_approval';
  message: string;
}

export interface VerifyEmailResponse {
  ok: boolean;
  message: string;
}

function toConfig(data: AuthResponse): DashboardConfig {
  return {
    staffId: data.staff_id,
    userId: String(data.staff_id),
    userName: data.full_name,
    userEmail: data.email,
    role: data.role,
    authToken: `Bearer ${data.token}`,
  };
}

export async function loginStaff(email: string, password: string): Promise<DashboardConfig> {
  const data = await apiFetch<AuthResponse>(apiUrl(BACKEND_API_URL, '/staff/login'), {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return toConfig(data);
}

export async function signupStaff(
  email: string,
  password: string,
  full_name: string,
  role: string,
): Promise<SignupResponse> {
  return apiFetch<SignupResponse>(apiUrl(BACKEND_API_URL, '/staff/signup'), {
    method: 'POST',
    body: JSON.stringify({ email, password, full_name, role }),
  });
}

export async function verifyStaffEmail(token: string): Promise<VerifyEmailResponse> {
  return apiFetch<VerifyEmailResponse>(
    apiUrl(BACKEND_API_URL, `/staff/verify-email?token=${encodeURIComponent(token)}`),
  );
}

export async function resendStaffVerification(email: string): Promise<VerifyEmailResponse> {
  return apiFetch<VerifyEmailResponse>(apiUrl(BACKEND_API_URL, '/staff/resend-verification'), {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}
