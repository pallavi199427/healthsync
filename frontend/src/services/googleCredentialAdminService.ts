import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export interface GoogleCredentialStatus {
  configured: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

export async function getGoogleCredentialStatus(): Promise<GoogleCredentialStatus> {
  return apiFetch<GoogleCredentialStatus>(apiUrl(BACKEND_API_URL, '/admin/google-credential'));
}

export async function updateGoogleCredential(credentialJson: string): Promise<GoogleCredentialStatus> {
  return apiFetch<GoogleCredentialStatus>(apiUrl(BACKEND_API_URL, '/admin/google-credential'), {
    method: 'PUT',
    body: JSON.stringify({ credential_json: credentialJson }),
  });
}
