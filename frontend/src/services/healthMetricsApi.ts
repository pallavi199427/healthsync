import type {
  FetchMetricParams,
  HealthMetricResponse,
  GlucoseReading,
  HeartRateReading,
  HRVReading,
  SpO2Reading,
  RespiratoryRateReading,
  BloodPressureReading,
  StepsReading,
  EnergyReading,
  DistanceReading,
  SleepReading,
  TemperatureReading,
} from '../types/healthMetrics';
import { HEALTH_API_URL, apiUrl } from '../config/apiConfig';
import { getUserTimezone } from '../utils/timezone';
import { apiFetch } from './apiClient';

// Use dynamic API URL configuration
const API_BASE_URL = HEALTH_API_URL;

/**
 * Generic function to fetch health metrics from the backend API
 */
export async function fetchHealthMetric<T = any>({
  userId,
  metricType,
  date,
  startDate,
  endDate,
  limit,
  timezone,
}: FetchMetricParams): Promise<HealthMetricResponse<T>> {
  // Build query parameters
  const params = new URLSearchParams();

  if (date) {
    params.append('date', date);
  } else {
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
  }

  // Only add limit if specified
  if (limit !== undefined) {
    params.append('limit', limit.toString());
  }

  // Always include timezone - auto-detect from browser if not provided
  const userTimezone = timezone || getUserTimezone();
  params.append('timezone', userTimezone);

  // Construct URL
  const url = apiUrl(API_BASE_URL, `/health/users/${userId}/${metricType}?${params}`);

  return apiFetch<HealthMetricResponse<T>>(url);
}

/**
 * Batch fetch glucose data for multiple users in a single request
 */
export async function fetchBatchGlucoseData(
  userIds: string[],
  params: Omit<FetchMetricParams, 'metricType' | 'userId'>
): Promise<Record<string, HealthMetricResponse<GlucoseReading>>> {
  // Build query parameters
  const queryParams = new URLSearchParams();
  queryParams.append('user_ids', userIds.join(','));

  if (params.date) {
    queryParams.append('date', params.date);
  } else {
    if (params.startDate) queryParams.append('start_date', params.startDate);
    if (params.endDate) queryParams.append('end_date', params.endDate);
  }

  if (params.limit !== undefined) {
    queryParams.append('limit', params.limit.toString());
  }

  // Always include timezone
  const userTimezone = params.timezone || getUserTimezone();
  queryParams.append('timezone', userTimezone);

  // Construct batch URL
  const url = apiUrl(API_BASE_URL, `/health/users/batch/glucose?${queryParams}`);

  const result = await apiFetch<{ data: Record<string, HealthMetricResponse<GlucoseReading>> }>(url);
  return result.data || {};
}

/**
 * Fetch glucose (CGM) readings
 */
export async function fetchGlucoseData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<GlucoseReading>> {
  return fetchHealthMetric<GlucoseReading>({
    ...params,
    metricType: 'glucose',
  });
}

/**
 * Fetch heart rate readings
 */
export async function fetchHeartRateData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<HeartRateReading>> {
  return fetchHealthMetric<HeartRateReading>({
    ...params,
    metricType: 'heart-rate',
  });
}

/**
 * Fetch HRV (heart rate variability) readings
 */
export async function fetchHRVData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<HRVReading>> {
  return fetchHealthMetric<HRVReading>({
    ...params,
    metricType: 'hrv',
  });
}

/**
 * Fetch SpO2 (blood oxygen) readings
 */
export async function fetchSpO2Data(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<SpO2Reading>> {
  return fetchHealthMetric<SpO2Reading>({
    ...params,
    metricType: 'spo2',
  });
}

/**
 * Fetch respiratory rate readings
 */
export async function fetchRespiratoryRateData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<RespiratoryRateReading>> {
  return fetchHealthMetric<RespiratoryRateReading>({
    ...params,
    metricType: 'respiratory-rate',
  });
}

/**
 * Fetch blood pressure readings
 */
export async function fetchBloodPressureData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<BloodPressureReading>> {
  return fetchHealthMetric<BloodPressureReading>({
    ...params,
    metricType: 'blood-pressure',
  });
}

/**
 * Fetch steps readings
 */
export async function fetchStepsData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<StepsReading>> {
  return fetchHealthMetric<StepsReading>({
    ...params,
    metricType: 'steps',
  });
}

/**
 * Fetch energy burned readings
 */
export async function fetchEnergyData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<EnergyReading>> {
  return fetchHealthMetric<EnergyReading>({
    ...params,
    metricType: 'energy',
  });
}

/**
 * Fetch distance (walking/running) readings
 */
export async function fetchDistanceData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<DistanceReading>> {
  return fetchHealthMetric<DistanceReading>({
    ...params,
    metricType: 'distance',
  });
}

/**
 * Fetch sleep segment readings
 */
export async function fetchSleepData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<SleepReading>> {
  return fetchHealthMetric<SleepReading>({
    ...params,
    metricType: 'sleep',
  });
}

/**
 * Fetch body temperature readings
 */
export async function fetchTemperatureData(
  params: Omit<FetchMetricParams, 'metricType'>
): Promise<HealthMetricResponse<TemperatureReading>> {
  return fetchHealthMetric<TemperatureReading>({
    ...params,
    metricType: 'temperature',
  });
}

/**
 * AGP (Ambulatory Glucose Profile) data structure
 */
export interface AGPData {
  userId: string;
  startDate: string;
  endDate: string;
  intervalMinutes: number;
  timePoints: number[];
  percentiles: {
    p10: number[];
    p25: number[];
    median: number[];
    p75: number[];
    p90: number[];
  };
  stats: {
    totalReadings: number;
    daysOfData: number;
  };
}

/**
 * Fetch pre-computed AGP (Ambulatory Glucose Profile) data
 */
export async function fetchAGPData({
  userId,
  startDate,
  endDate,
  intervalMinutes = 60,
  timezone,
}: {
  userId: string;
  startDate?: string;
  endDate?: string;
  intervalMinutes?: number;
  timezone?: string;
}): Promise<AGPData> {
  const params = new URLSearchParams();

  if (startDate) params.append('start_date', startDate);
  if (endDate) params.append('end_date', endDate);
  params.append('interval_minutes', intervalMinutes.toString());

  const userTimezone = timezone || getUserTimezone();
  params.append('timezone', userTimezone);

  const url = apiUrl(API_BASE_URL, `/health/users/${userId}/agp?${params}`);

  return apiFetch<AGPData>(url);
}

/**
 * Glucose Metrics data structure
 */
export interface GlucoseMetricsData {
  userId: string;
  startDate: string;
  endDate: string;
  timezone: string;
  timeInRange: {
    overall: {
      tbr: number;
      tir: number;
      tar: number;
      tbrHours: number;
      tirHours: number;
      tarHours: number;
      tbrEpisodes: number;
      tarEpisodes: number;
    };
    daily: Array<{
      date: string;
      tbr: number;
      tir: number;
      tar: number;
      tbrHours: number;
      tirHours: number;
      tarHours: number;
    }>;
  };
  glucoseDips: {
    overall: {
      totalDips: number;
      dayDips: number;
      nightDips: number;
      avgDuration: number;
    };
    daily: Array<{
      date: string;
      dayDips: number;
      nightDips: number;
      totalDips: number;
    }>;
    details: Array<{
      startTime: string;
      endTime: string;
      duration: number;
      nadir: number;
      nadirTime: string;
      isDayTime: boolean;
    }>;
  };
  averageGlucose: {
    overall: {
      mean: number;
      stdDev: number;
      cv: number;
      min: number;
      max: number;
    };
    daily: Array<{
      date: string;
      mean: number;
      stdDev: number;
      cv: number;
      min: number;
      max: number;
    }>;
  };
  nauc: {
    overall: number;
    daily: Array<{
      date: string;
      nauc: number;
      avgNightGlucose: number;
    }>;
  };
  mealSpikes: {
    overall: {
      totalSpikes: number;
      avgSpike: number;
      maxSpike: number;
    };
    daily: Array<{
      date: string;
      count: number;
      avgSpike: number;
    }>;
    details: Array<{
      timestamp: string;
      preGlucose: number;
      peakGlucose: number;
      peakTime: string;
      spike: number;
    }>;
  };
}

/**
 * Fetch pre-computed glucose metrics (TIR, dips, CV, NAUC, meal spikes)
 */
export async function fetchGlucoseMetrics({
  userId,
  startDate,
  endDate,
  timezone = 'Asia/Kolkata',
  includeDetails = true,
}: {
  userId: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
  includeDetails?: boolean;
}): Promise<GlucoseMetricsData> {
  const params = new URLSearchParams();

  if (startDate) params.append('start_date', startDate);
  if (endDate) params.append('end_date', endDate);
  params.append('timezone', timezone);
  params.append('include_details', includeDetails.toString());

  const url = apiUrl(API_BASE_URL, `/health/users/${userId}/glucose-metrics?${params}`);

  return apiFetch<GlucoseMetricsData>(url);
}

/**
 * Fetch Food IQ data (meal-to-glucose correlations)
 */
export async function fetchFoodIQ({
  userId,
  startDate,
  endDate,
  timezone = 'Asia/Kolkata',
}: {
  userId: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
}): Promise<{ items: any[] }> {
  const params = new URLSearchParams();

  if (startDate) params.append('start_date', startDate);
  if (endDate) params.append('end_date', endDate);
  params.append('timezone', timezone);

  // Nutrition base URL
  const url = apiUrl(API_BASE_URL, `/nutrition/users/${userId}/food-iq?${params}`);
  return apiFetch<{ items: any[] }>(url);
}

/**
 * Per-sensor CGM session metrics
 */
export interface ClinicalAuditSession {
  label: string;           // "Sensor 1", "Sensor 2", ...
  serial: string;          // sensor serial number
  vendor: string;
  start: string;           // ISO date
  end: string;             // ISO date
  metrics: {
    avg: number;
    tirPct: number;
    tbrPct: number;
    tarPct: number;
    gmi: number;
    cvPct: number;
    readingCount: number;
    dataSufficiencyPct: number;
  } | null;                // null = insufficient coverage (<70%)
}

/**
 * Clinical Audit data structures — v2 (sensor-session-aware)
 * (camelCased by apiClient's apiFetch)
 */
export interface ClinicalAuditData {
  status: 'ok' | 'no_data' | 'insufficient_data' | 'error';
  message?: string;

  summary: {
    patientId: string;
    auditDate: string;
    sessionCount: number;
    validSessionCount: number;
    baselineLabel: string;
    recentLabel: string;
    baselineDates: string;
    recentDates: string;
  };

  sessions: ClinicalAuditSession[];

  comparison: {
    baseline: ClinicalAuditSession['metrics'] & {};
    recent: ClinicalAuditSession['metrics'] & {};
    deltaTir: number;
    deltaGmi: number;
    deltaCv: number;
    deltaTbr: number;
  };

  correlations: {
    activityDelta: number;
    carbDelta: number;
    baselineSteps: number;
    recentSteps: number;
    baselineCarbs: number;
    recentCarbs: number;
    correlationSteps: number;
    correlationCarbs: number;
    pValueSteps: number;
    insight: string;
  };

  medicationDelta: Array<{
    date: string;
    med: string;
    change: string;
    reason: string;
  }>;
}

/**
 * Fetch 360-degree Clinical Audit synthesis (sensor-session aware)
 */
export async function fetchClinicalAudit(userId: string): Promise<ClinicalAuditData> {
  const url = apiUrl(API_BASE_URL, `/health/users/${userId}/clinical-audit`);
  return apiFetch<ClinicalAuditData>(url);
}
