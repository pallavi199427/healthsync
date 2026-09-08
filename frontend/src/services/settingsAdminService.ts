import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export type SettingType = 'string' | 'boolean' | 'integer';

export interface SettingItem {
  key: string;
  value: string | number | boolean;
  type: SettingType;
  label: string;
  description: string;
}

interface SettingsListResponse {
  settings: SettingItem[];
}

export async function listSettings(): Promise<SettingItem[]> {
  const data = await apiFetch<SettingsListResponse>(apiUrl(BACKEND_API_URL, '/admin/settings'));
  return data.settings;
}

export async function updateSetting(
  key: string,
  value: string | number | boolean,
): Promise<SettingItem> {
  return apiFetch<SettingItem>(apiUrl(BACKEND_API_URL, '/admin/settings'), {
    method: 'PATCH',
    body: JSON.stringify({ key, value }),
  });
}
