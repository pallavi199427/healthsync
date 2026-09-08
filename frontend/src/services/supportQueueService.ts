import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export type SupportQueueCategory = 'unpaid_plan' | 'kit_pending' | 'lab_pending' | 'payment_failed';

export interface SupportQueueItem {
  user_id: number;
  patient_name: string;
  category: SupportQueueCategory;
  reason: string;
  pending_since: string;
}

export interface SupportQueueCounts {
  unpaid_plans: number;
  kits_pending: number;
  labs_pending: number;
  failed_payments: number;
}

export interface SupportQueue {
  counts: SupportQueueCounts;
  items: SupportQueueItem[];
}

export async function getSupportQueue(): Promise<SupportQueue> {
  return apiFetch<SupportQueue>(apiUrl(BACKEND_API_URL, '/dashboard/support-queue'));
}
