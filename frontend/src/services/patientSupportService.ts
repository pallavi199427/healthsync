import { BACKEND_API_URL, apiUrl } from '../config/apiConfig';
import { apiFetch } from './apiClient';

export interface PlanInfo {
  user_plan_id: number;
  user_id: number;
  plan_id: number;
  user_plan_status: string;
  started_at: string | null;
  expires_at: string | null;
  name: string;
  duration_days: number;
  price_inr: number;
  features: string[];
}

export interface PaymentInfo {
  id: number;
  user_id: number;
  user_plan_id: number;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  amount_inr: number;
  payment_method: string | null;
  note: string | null;
  status: string;
  paid_at: string | null;
  created_at: string;
}

export interface KitOrderInfo {
  id: number;
  user_id: number;
  user_plan_id: number;
  status: string;
  is_replacement: boolean;
  courier_name: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export interface BloodTestInfo {
  id: number;
  user_id: number;
  user_plan_id: number;
  test_sequence: number;
  vendor_name: string;
  test_panel: string[] | null;
  status: string;
  scheduled_at: string | null;
  collected_at: string | null;
  notes: string | null;
  collection_address: { label?: string; [key: string]: unknown } | null;
  created_at: string;
}

export interface DeviceInfo {
  user_id: string;
  device_type: string;
  device_id: string;
  status: string;
  battery_level: number | null;
  mapped_at: string;
}

export interface SupportSummary {
  plan: PlanInfo | null;
  payments: PaymentInfo[];
  kit_orders: KitOrderInfo[];
  blood_tests: BloodTestInfo[];
  devices: DeviceInfo[];
}

export async function getSupportSummary(userId: string): Promise<SupportSummary> {
  return apiFetch<SupportSummary>(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/support-summary`));
}

export async function createPlan(userId: string, planId: number, reason?: string): Promise<PlanInfo> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/plan`), {
    method: 'POST',
    body: JSON.stringify({ plan_id: planId, reason }),
  });
}

export async function activatePlan(userId: string, userPlanId: number, reason?: string): Promise<PlanInfo> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/plan/activate`), {
    method: 'POST',
    body: JSON.stringify({ user_plan_id: userPlanId, reason }),
  });
}

export async function expirePlan(userId: string, userPlanId: number, reason?: string): Promise<void> {
  await apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/plan/expire`), {
    method: 'POST',
    body: JSON.stringify({ user_plan_id: userPlanId, reason }),
  });
}

export async function recordManualPayment(
  userId: string,
  body: { user_plan_id: number; amount: number; method: string; note?: string },
): Promise<PaymentInfo> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/payments`), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function createKitOrder(
  userId: string,
  body: { user_plan_id: number; is_replacement?: boolean },
): Promise<KitOrderInfo> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/kit-orders`), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateKitOrder(
  userId: string,
  kitOrderId: number,
  update: { status: string; courier_name?: string; tracking_number?: string; tracking_url?: string },
): Promise<KitOrderInfo> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/kit-orders/${kitOrderId}`), {
    method: 'PATCH',
    body: JSON.stringify(update),
  });
}

export interface TestTypeOption {
  value: string;
  label: string;
}

// Placeholder catalog — replace with the real panel list.
export const TEST_TYPE_CATALOG: TestTypeOption[] = [
  { value: 'hba1c_panel', label: 'HbA1c Panel' },
  { value: 'lipid_profile', label: 'Lipid Profile' },
  { value: 'fasting_glucose', label: 'Fasting Glucose' },
  { value: 'full_metabolic_panel', label: 'Full Metabolic Panel' },
  { value: 'thyroid_panel', label: 'Thyroid Panel' },
  { value: 'other', label: 'Other…' },
];

// Placeholder vendor list — replace with the real vendor list.
export const VENDOR_CATALOG: string[] = ['Metropolis Labs', 'Thyrocare', 'SRL Diagnostics', 'Other'];

export async function scheduleBloodTest(
  userId: string,
  body: {
    user_plan_id: number;
    vendor_name: string;
    test_type: string;
    test_type_other?: string;
    scheduled_at?: string;
    collection_address?: Record<string, unknown>;
  },
): Promise<BloodTestInfo> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/blood-tests`), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateBloodTest(
  userId: string,
  bloodTestId: number,
  update: { status: string; scheduled_at?: string; collected_at?: string; notes?: string },
): Promise<BloodTestInfo> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/blood-tests/${bloodTestId}`), {
    method: 'PATCH',
    body: JSON.stringify(update),
  });
}

export async function uploadLabReport(
  userId: string,
  bloodTestId: number,
  file: File,
  hba1c?: string,
  fastingGlucose?: string,
): Promise<unknown> {
  const form = new FormData();
  form.append('file', file);
  if (hba1c) form.append('hba1c', hba1c);
  if (fastingGlucose) form.append('fasting_glucose', fastingGlucose);
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/blood-tests/${bloodTestId}/report`), {
    method: 'POST',
    body: form,
  });
}

export async function requestRefund(userId: string, paymentId: number, amount: number, reason: string): Promise<void> {
  await apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/payments/${paymentId}/refund`), {
    method: 'POST',
    body: JSON.stringify({ amount, reason }),
  });
}

export async function assignDoctor(userId: string, doctorId: number | null): Promise<{ id: number; assignedDoctorId: number | null }> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/doctor`), {
    method: 'PATCH',
    body: JSON.stringify({ doctor_id: doctorId }),
  });
}

export async function assignDha(userId: string, dhaId: number | null): Promise<{ id: number; assignedDhaId: number | null }> {
  return apiFetch(apiUrl(BACKEND_API_URL, `/dashboard/patient/${userId}/dha`), {
    method: 'PATCH',
    body: JSON.stringify({ dha_id: dhaId }),
  });
}

export interface Plan {
  id: number;
  name: string;
  duration_days: number;
  price_inr: number;
  features: string[];
}

export async function listPlans(): Promise<Plan[]> {
  return apiFetch<Plan[]>(apiUrl(BACKEND_API_URL, '/commercial/plans'));
}
