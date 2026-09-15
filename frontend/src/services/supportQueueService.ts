import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export type SupportQueueCategory = 'unpaid_plan' | 'kit_pending' | 'lab_pending' | 'payment_failed';

export interface SupportQueueItem {
  userId: number;
  patientName: string;
  category: SupportQueueCategory;
  reason: string;
  pendingSince: string;
}

export interface SupportQueueCounts {
  unpaidPlans: number;
  kitsPending: number;
  labsPending: number;
  failedPayments: number;
}

export interface SupportQueue {
  counts: SupportQueueCounts;
  items: SupportQueueItem[];
}

export async function getSupportQueue(): Promise<SupportQueue> {
  return apiFetch<SupportQueue>(apiUrl(BACKEND_API_URL, '/dashboard/support-queue'));
}
